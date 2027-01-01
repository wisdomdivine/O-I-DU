// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { iduClient } from "../clients/idu.js";
import { oduClient, type OduSmsMessage } from "../clients/odu.js";
import {
  getEncryptedSecret,
  getEncryptedSmsCache,
  getPlanConfig,
  recordSignalSample,
  recordUsageSample,
  saveEncryptedSmsCache,
  syncDeviceUsage,
  updatePlanConfig,
  type PlanConfig,
} from "../db/store.js";

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
let lastAutoPlanSyncAt = 0;

export async function runTelemetrySample(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const pub = await oduClient.getPublicStatus();
    if (pub.reachable) {
      recordSignalSample({
        networkType: pub.networkType,
        signalBars: pub.signalBars,
        nrBand: pub.nr.band,
        nrRsrp: pub.nr.rsrp,
        nrRsrq: pub.nr.rsrq,
        nrSinr: pub.nr.sinr,
        lteBand: pub.lte.band,
        lteRsrp: pub.lte.rsrp,
        lteSinr: pub.lte.sinr,
      });
    }

    if (getEncryptedSecret("odu_password")) {
      const stats = await oduClient.getLiveStats();
      if (stats.authenticated && (stats.monthRxBytes > 0 || stats.monthTxBytes > 0)) {
        recordUsageSample({
          monthRxBytes: stats.monthRxBytes,
          monthTxBytes: stats.monthTxBytes,
          rxSpeedBps: stats.rxSpeedBps,
          txSpeedBps: stats.txSpeedBps,
        });
      }
      // Periodically check MTN inbox for automatic plan renewal updates
      void autoSyncPlanFromSms().catch(() => {});
    }

    if (getEncryptedSecret("idu_password")) {
      const { devices } = await iduClient.getConnectedDevices();
      for (const d of devices) {
        syncDeviceUsage({
          mac: d.mac,
          routerDown: d.downloadBytes,
          routerUp: d.uploadBytes,
          downSpeedBps: d.downloadSpeedBps,
          upSpeedBps: d.uploadSpeedBps,
          capped: d.routerCounterCapped,
        });
      }
    }
  } catch {
    // Keep background collector silent and resilient
  } finally {
    running = false;
  }
}

export function startBackgroundCollector(): void {
  if (timer) return;
  // Initial sample shortly after boot
  setTimeout(() => {
    void runTelemetrySample();
  }, 1500);
  // Sample every 60 seconds
  timer = setInterval(() => {
    void runTelemetrySample();
  }, 60_000);
}

export interface ExtractedOtp {
  code: string;
  sender: string;
  receivedAt: string;
  smsId: string;
  preview: string;
}

const OTP_KEYWORD_RE = /\b(otp|one time|verification|verify|passcode|login code|security code|pin|code)\b/i;

export function extractLatestOtp(messages: OduSmsMessage[]): ExtractedOtp | null {
  for (const msg of messages) {
    if (msg.direction === "outgoing") continue;
    const isLikelySender = /mymtn|mtn|verify|auth|bank|otp|alert/i.test(msg.sender);
    if (!OTP_KEYWORD_RE.test(msg.body) && !isLikelySender) continue;

    // Prefer a 4 to 8 digit standalone code right after "is", ":", or "code"
    const contextual = msg.body.match(
      /(?:otp|code|pin|passcode|token)\s*(?:is|:)?\s*([0-9]{4,8})\b/i
    );
    const fallback = msg.body.match(/\b([0-9]{4,8})\b/);
    const code = contextual?.[1] ?? (OTP_KEYWORD_RE.test(msg.body) ? fallback?.[1] : undefined);
    if (code) {
      return {
        code,
        sender: msg.sender,
        receivedAt: msg.receivedAt,
        smsId: msg.id,
        preview: msg.body.length > 110 ? `${msg.body.slice(0, 110)}...` : msg.body,
      };
    }
  }
  return null;
}

export interface ParsedSmsPlan {
  phoneNumber?: string;
  purchaseDate?: string;
  expiryDate?: string;
  planName?: string;
  quotaGb?: number | null;
  isUnlimited?: boolean;
  matchedMessage?: string;
}

function normalizeNgPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 10 && /^[789]/.test(digits)) {
    return `0${digits}`;
  }
  return digits;
}

function parseExpiryDateFromBody(body: string): string | null {
  // Match DD/MM/YYYY or DD-MM-YYYY after expire/expires/expiring/expiry/valid until/valid till
  const dmy = body.match(
    /(?:(?:will\s+)?expir(?:e|es|ed|ing|y)|valid\s+(?:until|till))\s*(?:on\s*)?(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/i
  );
  if (dmy) {
    const day = Number(dmy[1]);
    const mon = Number(dmy[2]);
    const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // Match YYYY-MM-DD or YYYY/MM/DD
  const ymd = body.match(
    /(?:(?:will\s+)?expir(?:e|es|ed|ing|y)|valid\s+(?:until|till))\s*(?:on\s*)?(\d{4})[/-](\d{1,2})[/-](\d{1,2})/i
  );
  if (ymd) {
    const yr = ymd[1];
    const mon = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  return null;
}

export function parsePlanFromSms(messages: OduSmsMessage[]): ParsedSmsPlan {
  const out: ParsedSmsPlan = {};

  for (const msg of messages) {
    if (msg.direction === "outgoing") continue;

    if (!out.phoneNumber) {
      const m =
        msg.body.match(/linked to your number\s*((?:234|0)?[789][01]\d{8})/i) ||
        msg.body.match(/your number\s*((?:234|0)?[789][01]\d{8})\s+has been/i);
      if (m?.[1]) {
        out.phoneNumber = normalizeNgPhone(m[1]);
      }
    }

    // Look for genuine plan activation or renewal confirmation messages with an expiry date
    if (!out.expiryDate) {
      const isPlanEvent =
        /\b(activation|renew(?:al|ed)|subscrib(?:ed|ption)|bundle|broadband|odu|5g|data plan)\b/i.test(
          msg.body
        );
      const parsedExpiry = parseExpiryDateFromBody(msg.body);
      if (parsedExpiry && isPlanEvent) {
        out.expiryDate = parsedExpiry;
        out.matchedMessage = msg.body;
        if (msg.receivedAt && /^\d{4}-\d{2}-\d{2}/.test(msg.receivedAt)) {
          out.purchaseDate = msg.receivedAt.slice(0, 10);
        }

        // Extract exact plan name from "Activation of <plan> was successful" or "Renewal of <plan>"
        const actMatch = msg.body.match(
          /(?:activation|renewal)\s+of\s+([A-Za-z0-9][A-Za-z0-9\s.+]{1,42}?)\s+(?:was\s+successful|is\s+successful|has\s+been)/i
        );
        if (actMatch?.[1]) {
          const cleanName = actMatch[1].trim();
          out.planName = /^mtn\b/i.test(cleanName) ? cleanName : `MTN ${cleanName}`;
        } else if (/unlimited/i.test(msg.body)) {
          out.planName = "MTN 5G Unlimited Broadband";
        } else if (/broadband/i.test(msg.body)) {
          out.planName = "MTN Home Broadband";
        }

        // Determine unlimited vs capped strictly from this matched renewal message
        const gb = msg.body.match(/(\d+(?:\.\d+)?)\s*GB\b/i);
        if (/\b(unlimited|mbps|odu\s+\d+m)/i.test(msg.body) && !gb) {
          out.isUnlimited = true;
          out.quotaGb = null;
        } else if (gb) {
          out.quotaGb = Number(gb[1]);
          out.isUnlimited = false;
        }
      }
    }
  }

  return out;
}

export async function autoSyncPlanFromSms(
  existingMessages?: OduSmsMessage[],
  force = false
): Promise<{ plan: PlanConfig; renewed: boolean; foundExpiry: boolean; foundPhone: boolean }> {
  const current = getPlanConfig();
  const todayIso = new Date().toISOString().slice(0, 10);
  const isExpired = current.expiryDate < todayIso;
  const now = Date.now();

  // Throttle automatic background checks to every 5 minutes unless forced or plan is expired
  if (!force && !existingMessages && now - lastAutoPlanSyncAt < (isExpired ? 60_000 : 5 * 60_000)) {
    return { plan: current, renewed: false, foundExpiry: false, foundPhone: false };
  }

  let messages = existingMessages;
  if (!messages) {
    lastAutoPlanSyncAt = now;
    if (getEncryptedSecret("odu_password")) {
      try {
        messages = await oduClient.getSmsMessages();
        saveEncryptedSmsCache(
          messages.map((m) => ({
            id: m.id,
            sender: m.sender,
            body: m.body,
            receivedAt: m.receivedAt,
            isUnread: m.isUnread,
            tag: m.tag,
          }))
        );
      } catch {
        messages = getEncryptedSmsCache().map((m) => ({ ...m, direction: "incoming" as const }));
      }
    } else {
      messages = getEncryptedSmsCache().map((m) => ({ ...m, direction: "incoming" as const }));
    }
  }

  const parsed = parsePlanFromSms(messages);
  const hasNewerExpiry = Boolean(
    parsed.expiryDate &&
      (force ||
        current.source === "estimated" ||
        parsed.expiryDate > current.expiryDate ||
        (parsed.expiryDate === current.expiryDate &&
          parsed.purchaseDate &&
          parsed.purchaseDate > current.purchaseDate))
  );
  const hasMissingPhone = Boolean(
    parsed.phoneNumber && (!current.phoneNumber || current.phoneNumber === "Not set")
  );

  if (!hasNewerExpiry && !hasMissingPhone) {
    return {
      plan: current,
      renewed: false,
      foundExpiry: Boolean(parsed.expiryDate),
      foundPhone: Boolean(parsed.phoneNumber),
    };
  }

  const next = updatePlanConfig({
    planName: hasNewerExpiry && parsed.planName ? parsed.planName : current.planName,
    phoneNumber:
      (force || hasMissingPhone) && parsed.phoneNumber ? parsed.phoneNumber : current.phoneNumber,
    isUnlimited:
      hasNewerExpiry && parsed.isUnlimited !== undefined ? parsed.isUnlimited : current.isUnlimited,
    quotaGb: hasNewerExpiry && parsed.quotaGb !== undefined ? parsed.quotaGb : current.quotaGb,
    purchaseDate: hasNewerExpiry && parsed.purchaseDate ? parsed.purchaseDate : current.purchaseDate,
    expiryDate: hasNewerExpiry && parsed.expiryDate ? parsed.expiryDate : current.expiryDate,
    source: hasNewerExpiry ? "sms" : current.source,
    notes: hasNewerExpiry ? "Renewal confirmed from MTN SMS" : current.notes,
  });

  return {
    plan: next,
    renewed: hasNewerExpiry,
    foundExpiry: Boolean(parsed.expiryDate),
    foundPhone: Boolean(parsed.phoneNumber),
  };
}

// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { iduClient } from "../clients/idu.js";
import { oduClient, type OduSmsMessage } from "../clients/odu.js";
import {
  getEncryptedSecret,
  recordSignalSample,
  recordUsageSample,
  syncDeviceUsage,
} from "../db/store.js";

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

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

export function parsePlanFromSms(messages: OduSmsMessage[]): ParsedSmsPlan {
  const out: ParsedSmsPlan = {};

  for (const msg of messages) {
    if (!out.phoneNumber) {
      const m = msg.body.match(/linked to your number\s*(0?[789][01]\d{8})/i);
      if (m?.[1]) {
        out.phoneNumber = m[1].startsWith("0") ? m[1] : `0${m[1]}`;
      }
    }

    // Look for explicit expiry dates (e.g. "expires on 31/12/2026" or "valid till 2026-12-31")
    if (!out.expiryDate) {
      const dmy = msg.body.match(
        /(?:expir(?:es|ing|y)|valid\s+(?:until|till))\s*(?:on\s*)?(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/i
      );
      if (dmy) {
        const day = dmy[1].padStart(2, "0");
        const mon = dmy[2].padStart(2, "0");
        const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
        out.expiryDate = `${yr}-${mon}-${day}`;
        out.matchedMessage = msg.body;
        if (msg.receivedAt && msg.receivedAt.length >= 10) {
          out.purchaseDate = msg.receivedAt.slice(0, 10);
        }
      }
    }

    if (!out.planName && /broadband|unlimited|5g/i.test(msg.body)) {
      if (/unlimited/i.test(msg.body)) {
        out.isUnlimited = true;
        out.planName = "MTN 5G Unlimited Broadband";
      }
    }

    if (out.quotaGb === undefined) {
      const gb = msg.body.match(/(\d+(?:\.\d+)?)\s*GB\b/i);
      if (gb && !/1GB data, valid for 3 days/i.test(msg.body)) {
        out.quotaGb = Number(gb[1]);
        out.isUnlimited = false;
      }
    }
  }

  return out;
}

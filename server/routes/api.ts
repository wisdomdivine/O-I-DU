// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import QRCode from "qrcode";
import { z } from "zod";
import { iduClient } from "../clients/idu.js";
import { oduClient } from "../clients/odu.js";
import {
  addUssdHistory,
  bumpSessionEpoch,
  deleteEncryptedSecret,
  getAllDeviceAliases,
  getAppLockState,
  getEncryptedSecret,
  getEncryptedSmsCache,
  getPlanConfig,
  getRouterHosts,
  getSignalHistory,
  getUsageTrend,
  getUssdHistory,
  hasEncryptedSecret,
  recordSignalSample,
  recordUsageSample,
  saveEncryptedSmsCache,
  setEncryptedSecret,
  setSetting,
  syncDeviceUsage,
  updatePlanConfig,
  upsertDeviceAlias,
} from "../db/store.js";
import { getMasterKey, hashPasscode, verifyPasscode } from "../security/crypto.js";
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  checkUnlockRateLimit,
  clearUnlockFailures,
  createSessionToken,
  parseCookie,
  recordUnlockFailure,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "../security/session.js";
import {
  applyCalibration,
  getCalibrationState,
  revertCalibration,
} from "../services/calibration.js";
import { extractLatestOtp, parsePlanFromSms, runTelemetrySample } from "../services/collector.js";
import { getLanStatus, startLanListener, stopLanListener } from "../services/lan.js";
import { runLatencyCheck } from "../services/latency.js";

const ipv4Schema = z
  .string()
  .trim()
  .regex(/^(\d{1,3}\.){3}\d{1,3}$/, "Enter a valid local IP address");

const credentialsSchema = z.object({
  iduHost: ipv4Schema.optional(),
  oduHost: ipv4Schema.optional(),
  iduPassword: z.string().min(1).max(128).optional(),
  oduPassword: z.string().min(1).max(128).optional(),
});

const appLockSchema = z.object({
  enabled: z.boolean(),
  passcode: z.string().min(4).max(64).optional(),
  currentPasscode: z.string().min(1).max(64).optional(),
});

const unlockSchema = z.object({
  passcode: z.string().min(1).max(64),
});

const planSchema = z.object({
  planName: z.string().trim().min(1).max(80),
  phoneNumber: z.string().trim().regex(/^[+0-9\s]{7,20}$/, "Enter a valid phone number"),
  isUnlimited: z.boolean(),
  quotaGb: z.number().positive().max(100_000).nullable(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
  source: z.enum(["manual", "sms", "estimated"]).optional().default("manual"),
  notes: z.string().max(240).optional().default(""),
});

const sendSmsSchema = z.object({
  number: z.string().trim().regex(/^[+0-9]{2,20}$/, "Enter a valid recipient number or shortcode"),
  message: z.string().trim().min(1).max(640),
});

const ussdSchema = z.object({
  code: z.string().trim().regex(/^[*#0-9]{2,32}$/, "USSD code may only include digits, * and #"),
});

const aliasSchema = z.object({
  nickname: z.string().trim().max(48),
  deviceType: z.enum(["laptop", "phone", "tablet", "tv", "console", "device"]).optional().default("device"),
});

const blockSchema = z.object({
  hostname: z.string().max(64).optional().default("Device"),
  blocked: z.boolean(),
});

const rebootSchema = z.object({
  target: z.enum(["idu", "odu"]),
});

const MAC_REGEX = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;

function buildWifiQrString(ssid: string, password: string, hidden: boolean): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
  const auth = password ? "WPA" : "nopass";
  return `WIFI:T:${auth};S:${esc(ssid)};P:${esc(password)};H:${hidden ? "true" : "false"};;`;
}

export function createApiRoutes(): Hono {
  const api = new Hono();

  api.get("/health", (c) => c.json({ ok: true, time: Date.now() }));

  // --- Auth & Vault Status ---
  api.get("/auth/status", (c) => {
    const lock = getAppLockState();
    const token = parseCookie(c.req.header("cookie"), SESSION_COOKIE_NAME);
    const unlocked = !lock.enabled || verifySessionToken(token, lock.sessionEpoch);
    const { backend } = getMasterKey();
    const hosts = getRouterHosts();

    return c.json({
      lockEnabled: lock.enabled,
      unlocked,
      hasIduPassword: hasEncryptedSecret("idu_password"),
      hasOduPassword: hasEncryptedSecret("odu_password"),
      vaultReady: hasEncryptedSecret("idu_password") && hasEncryptedSecret("odu_password"),
      keyStorage: backend,
      hosts,
    });
  });

  api.post("/auth/unlock", async (c) => {
    const clientKey = "local";
    const rate = checkUnlockRateLimit(clientKey);
    if (!rate.allowed) {
      return c.json(
        { error: `Too many attempts. Try again in ${rate.retryAfterSec} seconds.` },
        429
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = unlockSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Enter your dashboard passcode" }, 400);
    }

    const lock = getAppLockState();
    if (!lock.enabled || !lock.hash) {
      return c.json({ ok: true });
    }

    if (!verifyPasscode(parsed.data.passcode, lock.hash)) {
      const fail = recordUnlockFailure(clientKey);
      return c.json(
        {
          error:
            fail.retryAfterSec > 0
              ? `Wrong passcode. Locked for ${fail.retryAfterSec} seconds.`
              : "Wrong passcode",
        },
        401
      );
    }

    clearUnlockFailures(clientKey);
    const token = createSessionToken(lock.sessionEpoch);
    c.header("Set-Cookie", buildSessionCookieHeader(token));
    return c.json({ ok: true });
  });

  api.post("/auth/lock", (c) => {
    bumpSessionEpoch();
    c.header("Set-Cookie", buildClearSessionCookieHeader());
    return c.json({ ok: true });
  });

  api.post("/auth/logout", async (c) => {
    await Promise.allSettled([iduClient.logout(), oduClient.logout()]);
    deleteEncryptedSecret("idu_password");
    deleteEncryptedSecret("odu_password");
    bumpSessionEpoch();
    c.header("Set-Cookie", buildClearSessionCookieHeader());
    return c.json({ ok: true });
  });

  api.post("/vault/credentials", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = credentialsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid vault input" }, 400);
    }

    const { iduHost, oduHost, iduPassword, oduPassword } = parsed.data;
    const prevHosts = getRouterHosts();
    const hadIdu = hasEncryptedSecret("idu_password");
    const hadOdu = hasEncryptedSecret("odu_password");

    // Require both passwords to be present (either already saved or provided now)
    if (!hadIdu && !iduPassword) {
      return c.json({ error: "Enter your indoor WiFi router password", field: "iduPassword" }, 400);
    }
    if (!hadOdu && !oduPassword) {
      return c.json({ error: "Enter your outdoor antenna password", field: "oduPassword" }, 400);
    }

    // Temporarily apply host changes only for live verification; roll back if any check fails
    if (iduHost) setSetting("idu_host", iduHost);
    if (oduHost) setSetting("odu_host", oduHost);

    const results: { idu?: string; odu?: string } = {};

    try {
      // Mandatory live verification against BOTH routers BEFORE saving either password
      if (oduPassword) {
        try {
          await oduClient.loginWithPassword(oduPassword);
          results.odu = "verified";
        } catch (err) {
          throw Object.assign(
            new Error(err instanceof Error ? err.message : "Could not verify outdoor unit password"),
            { field: "oduPassword" }
          );
        }
      }

      if (iduPassword) {
        try {
          await iduClient.loginWithPassword(iduPassword);
          results.idu = "verified";
        } catch (err) {
          throw Object.assign(
            new Error(err instanceof Error ? err.message : "Could not verify indoor router password"),
            { field: "iduPassword" }
          );
        }
      }
    } catch (err) {
      // Atomic rollback on failure: restore previous host settings and clear any partial router session
      setSetting("idu_host", prevHosts.iduHost);
      setSetting("odu_host", prevHosts.oduHost);
      iduClient.invalidateSession();
      oduClient.invalidateSession();

      const field = err && typeof err === "object" && "field" in err ? (err as { field: string }).field : undefined;
      return c.json(
        {
          error: err instanceof Error ? err.message : "Router credential verification failed",
          field,
        },
        400
      );
    }

    // Both verified cleanly -> encrypt and persist atomically
    if (iduPassword) setEncryptedSecret("idu_password", iduPassword);
    if (oduPassword) setEncryptedSecret("odu_password", oduPassword);

    // Trigger immediate fresh telemetry sample into SQLite
    void runTelemetrySample();

    return c.json({
      ok: true,
      results,
      hasIduPassword: hasEncryptedSecret("idu_password"),
      hasOduPassword: hasEncryptedSecret("odu_password"),
    });
  });

  api.post("/vault/applock", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = appLockSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Passcode must be at least 4 characters" }, 400);
    }

    const lock = getAppLockState();
    if (lock.enabled && lock.hash) {
      if (!parsed.data.currentPasscode || !verifyPasscode(parsed.data.currentPasscode, lock.hash)) {
        return c.json({ error: "Current passcode is incorrect" }, 401);
      }
    }

    if (parsed.data.enabled) {
      if (!parsed.data.passcode) {
        return c.json({ error: "Choose a new passcode of at least 4 characters" }, 400);
      }
      setEncryptedSecret("app_lock_hash", hashPasscode(parsed.data.passcode));
      const epoch = bumpSessionEpoch();
      const token = createSessionToken(epoch);
      c.header("Set-Cookie", buildSessionCookieHeader(token));
    } else {
      deleteEncryptedSecret("app_lock_hash");
      stopLanListener();
      bumpSessionEpoch();
      c.header("Set-Cookie", buildClearSessionCookieHeader());
    }

    return c.json({ ok: true, lockEnabled: parsed.data.enabled });
  });

  // --- Opt-in WiFi Phone Access (requires Dashboard Lock) ---
  api.get("/lan", async (c) => {
    const status = getLanStatus();
    const qrDataUrl = status.url
      ? await QRCode.toDataURL(status.url, {
          margin: 1,
          width: 220,
          color: { dark: "#0A0A0A", light: "#FFFFFF" },
        })
      : "";
    return c.json({ ...status, qrDataUrl });
  });

  api.post("/lan", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = z.object({ enabled: z.boolean() }).safeParse(body);
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);

    if (parsed.data.enabled) {
      const res = startLanListener();
      if (!res.ok) {
        return c.json({ error: res.error ?? "Could not enable WiFi phone access" }, 400);
      }
    } else {
      stopLanListener();
    }

    const status = getLanStatus();
    const qrDataUrl = status.url
      ? await QRCode.toDataURL(status.url, {
          margin: 1,
          width: 220,
          color: { dark: "#0A0A0A", light: "#FFFFFF" },
        })
      : "";
    return c.json({ ...status, qrDataUrl });
  });

  // --- Real-time Server-Sent Events telemetry stream (every 2s) ---
  api.get("/stream", (c) => {
    c.header("Cache-Control", "no-cache, no-transform");
    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      let aborted = false;
      stream.onAbort(() => {
        aborted = true;
      });

      let tick = 0;
      let cachedIdu = await iduClient.getStatus().catch(() => null);

      while (!aborted) {
        try {
          const [oduPublic, oduStats] = await Promise.all([
            oduClient.getPublicStatus(),
            oduClient.getLiveStats(),
          ]);

          // Refresh IDU device counts every 5th tick (~10s) to keep IDU light
          if (tick % 5 === 0) {
            cachedIdu = await iduClient.getStatus().catch(() => cachedIdu);
          }

          // Opportunistically record samples into SQLite (internally throttled to ~25s)
          if (oduPublic.reachable) {
            recordSignalSample({
              networkType: oduPublic.networkType,
              signalBars: oduPublic.signalBars,
              nrBand: oduPublic.nr.band,
              nrRsrp: oduPublic.nr.rsrp,
              nrRsrq: oduPublic.nr.rsrq,
              nrSinr: oduPublic.nr.sinr,
              lteBand: oduPublic.lte.band,
              lteRsrp: oduPublic.lte.rsrp,
              lteSinr: oduPublic.lte.sinr,
            });
          }
          if (oduStats.authenticated && (oduStats.monthRxBytes > 0 || oduStats.monthTxBytes > 0)) {
            recordUsageSample({
              monthRxBytes: oduStats.monthRxBytes,
              monthTxBytes: oduStats.monthTxBytes,
              rxSpeedBps: oduStats.rxSpeedBps,
              txSpeedBps: oduStats.txSpeedBps,
            });
          }

          if (aborted) break;

          await stream.writeSSE({
            event: "tick",
            id: String(++tick),
            data: JSON.stringify({
              ts: Date.now(),
              oduPublic,
              oduStats,
              iduStatus: cachedIdu,
            }),
          });
        } catch {
          if (aborted) break;
          await stream.writeSSE({
            event: "ping",
            data: String(Date.now()),
          });
        }

        await stream.sleep(2000);
      }
    });
  });

  // --- Unified Overview ---
  api.get("/overview", async (c) => {
    const [oduPublic, oduStats, iduStatus] = await Promise.all([
      oduClient.getPublicStatus(),
      oduClient.getLiveStats(),
      iduClient.getStatus(),
    ]);

    // Opportunistically record samples whenever overview refreshes
    if (oduPublic.reachable) {
      recordSignalSample({
        networkType: oduPublic.networkType,
        signalBars: oduPublic.signalBars,
        nrBand: oduPublic.nr.band,
        nrRsrp: oduPublic.nr.rsrp,
        nrRsrq: oduPublic.nr.rsrq,
        nrSinr: oduPublic.nr.sinr,
        lteBand: oduPublic.lte.band,
        lteRsrp: oduPublic.lte.rsrp,
        lteSinr: oduPublic.lte.sinr,
      });
    }
    if (oduStats.authenticated && (oduStats.monthRxBytes > 0 || oduStats.monthTxBytes > 0)) {
      recordUsageSample({
        monthRxBytes: oduStats.monthRxBytes,
        monthTxBytes: oduStats.monthTxBytes,
        rxSpeedBps: oduStats.rxSpeedBps,
        txSpeedBps: oduStats.txSpeedBps,
      });
    }

    const plan = getPlanConfig();
    const signalHistory = getSignalHistory(36);
    const hosts = getRouterHosts();
    const { backend } = getMasterKey();

    return c.json({
      fetchedAt: Date.now(),
      odu: {
        host: hosts.oduHost,
        public: oduPublic,
        stats: oduStats,
      },
      idu: {
        host: hosts.iduHost,
        status: iduStatus,
      },
      plan,
      signalHistory,
      security: {
        encryption: "AES 256 GCM",
        keyStorage: backend,
        lockEnabled: getAppLockState().enabled,
        hasIduPassword: hasEncryptedSecret("idu_password"),
        hasOduPassword: hasEncryptedSecret("odu_password"),
      },
    });
  });

  // --- Usage Trend ---
  api.get("/usage/trend", (c) => {
    const raw = c.req.query("range");
    const range: "24h" | "7d" | "30d" = raw === "24h" || raw === "7d" || raw === "30d" ? raw : "7d";
    return c.json({
      range,
      ...getUsageTrend(range),
    });
  });

  // --- Plan Purchase & Expiry ---
  api.get("/plan", (c) => c.json(getPlanConfig()));

  api.put("/plan", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = planSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid plan details" }, 400);
    }
    const updated = updatePlanConfig(parsed.data);
    return c.json(updated);
  });

  api.post("/plan/sync-sms", async (c) => {
    try {
      const messages = getEncryptedSecret("odu_password")
        ? await oduClient.getSmsMessages()
        : getEncryptedSmsCache().map((m) => ({ ...m, direction: "incoming" as const }));

      const parsed = parsePlanFromSms(messages);
      const current = getPlanConfig();
      const next = updatePlanConfig({
        planName: parsed.planName ?? current.planName,
        phoneNumber: parsed.phoneNumber ?? current.phoneNumber,
        isUnlimited: parsed.isUnlimited ?? current.isUnlimited,
        quotaGb: parsed.quotaGb !== undefined ? parsed.quotaGb : current.quotaGb,
        purchaseDate: parsed.purchaseDate ?? current.purchaseDate,
        expiryDate: parsed.expiryDate ?? current.expiryDate,
        source: parsed.expiryDate ? "sms" : current.source,
        notes: parsed.matchedMessage
          ? "Updated from MTN inbox message"
          : current.notes,
      });

      return c.json({
        plan: next,
        foundExpiry: Boolean(parsed.expiryDate),
        foundPhone: Boolean(parsed.phoneNumber),
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Could not read messages from outdoor unit" },
        502
      );
    }
  });

  // --- SMS + OTP Catcher ---
  api.get("/sms", async (c) => {
    if (!hasEncryptedSecret("odu_password")) {
      const cached = getEncryptedSmsCache().map((m) => ({ ...m, direction: "incoming" as const }));
      return c.json({
        messages: cached,
        latestOtp: extractLatestOtp(cached),
        fromCache: true,
        needsAuth: true,
      });
    }

    try {
      const messages = await oduClient.getSmsMessages();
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
      return c.json({
        messages,
        latestOtp: extractLatestOtp(messages),
        fromCache: false,
        needsAuth: false,
      });
    } catch (err) {
      const cached = getEncryptedSmsCache().map((m) => ({ ...m, direction: "incoming" as const }));
      return c.json({
        messages: cached,
        latestOtp: extractLatestOtp(cached),
        fromCache: true,
        needsAuth: false,
        error: err instanceof Error ? err.message : "Could not reach outdoor unit",
      });
    }
  });

  api.post("/sms/send", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = sendSmsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid message" }, 400);
    }
    try {
      const res = await oduClient.sendSms(parsed.data.number, parsed.data.message);
      if (!res.ok) return c.json({ error: res.error ?? "Message failed to send" }, 502);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Failed to send SMS" }, 502);
    }
  });

  api.post("/sms/read", async (c) => {
    const body = await c.req.json().catch(() => null);
    const schema = z.object({ ids: z.array(z.string().regex(/^\d+$/)).min(1).max(50) });
    const parsed = schema.safeParse(body);
    if (!parsed.success) return c.json({ error: "Invalid message IDs" }, 400);
    try {
      await oduClient.markSmsRead(parsed.data.ids);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Failed to update read state" }, 502);
    }
  });

  api.delete("/sms/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^\d+$/.test(id)) return c.json({ error: "Invalid message ID" }, 400);
    try {
      await oduClient.deleteSms([id]);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Failed to delete message" }, 502);
    }
  });

  // --- USSD Runner + Encrypted History ---
  api.get("/ussd/history", (c) => {
    return c.json({
      history: getUssdHistory(25),
      needsAuth: !hasEncryptedSecret("odu_password"),
    });
  });

  api.post("/ussd/send", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = ussdSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid USSD code" }, 400);
    }
    try {
      const result = await oduClient.sendUssd(parsed.data.code);
      const saved = addUssdHistory(parsed.data.code, result.reply);
      return c.json({
        ok: result.ok,
        entry: {
          id: saved.id,
          code: parsed.data.code,
          response: result.reply,
          createdAt: saved.createdAt,
        },
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "USSD request failed" }, 502);
    }
  });

  // --- Connected Devices (IDU) + Nicknames ---
  api.get("/devices", async (c) => {
    const aliases = getAllDeviceAliases();
    if (!hasEncryptedSecret("idu_password")) {
      return c.json({
        devices: [],
        blockedList: [],
        needsAuth: true,
      });
    }
    try {
      const { devices, blockedList, aclMode } = await iduClient.getConnectedDevices();
      const merged = devices.map((d) => {
        const alias = aliases[d.mac.toUpperCase()];
        const tracked = syncDeviceUsage({
          mac: d.mac,
          routerDown: d.downloadBytes,
          routerUp: d.uploadBytes,
          downSpeedBps: d.downloadSpeedBps,
          upSpeedBps: d.uploadSpeedBps,
          capped: d.routerCounterCapped,
        });
        return {
          ...d,
          downloadBytes: tracked.downloadBytes,
          uploadBytes: tracked.uploadBytes,
          totalBytes: tracked.downloadBytes + tracked.uploadBytes,
          nickname: alias?.nickname ?? "",
          deviceType: alias?.deviceType ?? "device",
        };
      });
      const mergedBlocked = blockedList.map((b) => ({
        ...b,
        nickname: aliases[b.mac.toUpperCase()]?.nickname ?? "",
      }));
      return c.json({
        devices: merged,
        blockedList: mergedBlocked,
        aclMode,
        needsAuth: false,
      });
    } catch (err) {
      return c.json(
        {
          devices: [],
          blockedList: [],
          needsAuth: false,
          error: err instanceof Error ? err.message : "Could not load devices from indoor router",
        },
        502
      );
    }
  });

  api.put("/devices/:mac/alias", async (c) => {
    const mac = decodeURIComponent(c.req.param("mac"));
    if (!MAC_REGEX.test(mac)) return c.json({ error: "Invalid MAC address" }, 400);
    const body = await c.req.json().catch(() => null);
    const parsed = aliasSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "Invalid nickname" }, 400);
    upsertDeviceAlias(mac, parsed.data.nickname, parsed.data.deviceType);
    return c.json({ ok: true });
  });

  api.post("/devices/:mac/block", async (c) => {
    const mac = decodeURIComponent(c.req.param("mac"));
    if (!MAC_REGEX.test(mac)) return c.json({ error: "Invalid MAC address" }, 400);
    const body = await c.req.json().catch(() => null);
    const parsed = blockSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "Invalid block request" }, 400);
    try {
      const res = await iduClient.setDeviceBlocked(mac, parsed.data.hostname, parsed.data.blocked);
      return c.json(res);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Failed to update access" }, 502);
    }
  });

  // --- WiFi Guest QR & Credentials ---
  api.get("/wifi", async (c) => {
    if (!hasEncryptedSecret("idu_password")) {
      return c.json({ needsAuth: true, wifi: null });
    }
    try {
      const wifi = await iduClient.getWifiCredentials();
      const [qr2g, qr5g] = await Promise.all([
        wifi.band2g.ssid
          ? QRCode.toDataURL(
              buildWifiQrString(wifi.band2g.ssid, wifi.band2g.password, wifi.band2g.hidden),
              { margin: 1, width: 220, color: { dark: "#0A0A0A", light: "#FFFFFF" } }
            )
          : Promise.resolve(""),
        wifi.band5g.ssid
          ? QRCode.toDataURL(
              buildWifiQrString(wifi.band5g.ssid, wifi.band5g.password, wifi.band5g.hidden),
              { margin: 1, width: 220, color: { dark: "#0A0A0A", light: "#FFFFFF" } }
            )
          : Promise.resolve(""),
      ]);

      return c.json({
        needsAuth: false,
        wifi: {
          ...wifi,
          band2g: { ...wifi.band2g, qrDataUrl: qr2g },
          band5g: { ...wifi.band5g, qrDataUrl: qr5g },
        },
      });
    } catch (err) {
      return c.json(
        {
          needsAuth: false,
          wifi: null,
          error: err instanceof Error ? err.message : "Could not fetch WiFi details",
        },
        502
      );
    }
  });

  // --- 3-Hop Latency Check ---
  api.get("/latency", async (c) => {
    const report = await runLatencyCheck();
    return c.json(report);
  });

  // --- One-Click Calibrated Setup + Encrypted Snapshot Revert ---
  api.get("/calibration", async (c) => {
    try {
      const state = await getCalibrationState();
      return c.json(state);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Could not inspect router settings" },
        502
      );
    }
  });

  api.post("/calibration/apply", async (c) => {
    try {
      const result = await applyCalibration();
      return c.json(result);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Could not apply calibrated settings" },
        502
      );
    }
  });

  api.post("/calibration/revert", async (c) => {
    try {
      const result = await revertCalibration();
      return c.json(result);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Could not restore previous settings" },
        400
      );
    }
  });

  // --- Dual Reboot ---
  api.post("/reboot", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = rebootSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "Select indoor or outdoor unit" }, 400);
    try {
      if (parsed.data.target === "odu") {
        await oduClient.reboot();
      } else {
        await iduClient.reboot();
      }
      return c.json({ ok: true, target: parsed.data.target });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Restart request failed" }, 502);
    }
  });

  return api;
}

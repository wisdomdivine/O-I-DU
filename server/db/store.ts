// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATA_DIR, decryptText, encryptText, getMasterKey } from "../security/crypto.js";

const DB_PATH = path.join(DATA_DIR, "oidu.db");

let dbInstance: DatabaseSync | null = null;

function ensureDbDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  ensureDbDir();
  // Ensure master key is initialized early
  getMasterKey();

  const db = new DatabaseSync(DB_PATH);
  try {
    fs.chmodSync(DB_PATH, 0o600);
  } catch {
    // Ignore on non-POSIX
  }

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS vault_secrets (
      key TEXT PRIMARY KEY,
      ciphertext TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usage_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      month_rx_bytes INTEGER NOT NULL,
      month_tx_bytes INTEGER NOT NULL,
      total_bytes INTEGER NOT NULL,
      delta_bytes INTEGER NOT NULL,
      rx_speed_bps INTEGER NOT NULL DEFAULT 0,
      tx_speed_bps INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_usage_ts ON usage_samples(ts);

    CREATE TABLE IF NOT EXISTS signal_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      network_type TEXT NOT NULL,
      signal_bars INTEGER NOT NULL,
      nr_band TEXT,
      nr_rsrp INTEGER,
      nr_rsrq INTEGER,
      nr_sinr REAL,
      lte_band TEXT,
      lte_rsrp INTEGER,
      lte_sinr REAL
    );
    CREATE INDEX IF NOT EXISTS idx_signal_ts ON signal_samples(ts);

    CREATE TABLE IF NOT EXISTS device_aliases (
      mac TEXT PRIMARY KEY,
      nickname TEXT NOT NULL,
      device_type TEXT NOT NULL DEFAULT 'device',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_usage (
      mac TEXT PRIMARY KEY,
      acc_download_bytes INTEGER NOT NULL DEFAULT 0,
      acc_upload_bytes INTEGER NOT NULL DEFAULT 0,
      last_router_down INTEGER NOT NULL DEFAULT 0,
      last_router_up INTEGER NOT NULL DEFAULT 0,
      last_seen_ts INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ussd_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL,
      response_enc TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sms_cache (
      sms_id TEXT PRIMARY KEY,
      sender_enc TEXT NOT NULL,
      body_enc TEXT NOT NULL,
      received_at TEXT NOT NULL,
      is_unread INTEGER NOT NULL DEFAULT 0,
      tag TEXT NOT NULL DEFAULT '0',
      synced_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plan_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      plan_name TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      is_unlimited INTEGER NOT NULL DEFAULT 1,
      quota_gb REAL,
      purchase_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      notes TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calibration_snapshots (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      snapshot_enc TEXT NOT NULL,
      applied_at INTEGER NOT NULL,
      changed_count INTEGER NOT NULL DEFAULT 0
    );
  `);

  dbInstance = db;
  seedDefaultPlanIfEmpty(db);
  repairCorruptedUsageDeltas(db);
  return db;
}

function computeSafeDelta(prevTotal: number, currTotal: number): number {
  if (currTotal >= prevTotal) {
    return currTotal - prevTotal;
  }
  // Only treat as a genuine monthly counter reset when counter drops sharply to a small value
  if (currTotal < prevTotal * 0.25 && currTotal < 5_000_000_000) {
    return currTotal;
  }
  return 0;
}

function repairCorruptedUsageDeltas(db: DatabaseSync): void {
  // Fast check: only run repair if any row has an impossible jitter spike (delta == total > 5 GB)
  const bad = db
    .prepare("SELECT 1 as found FROM usage_samples WHERE delta_bytes = total_bytes AND total_bytes > 5000000000 LIMIT 1")
    .get();
  if (!bad) return;

  const rows = db
    .prepare("SELECT id, total_bytes, delta_bytes FROM usage_samples ORDER BY ts ASC, id ASC")
    .all() as Array<{ id: number; total_bytes: number; delta_bytes: number }>;

  const updateStmt = db.prepare("UPDATE usage_samples SET delta_bytes = ? WHERE id = ?");
  let prevTotal: number | null = null;
  db.exec("BEGIN");
  try {
    for (const row of rows) {
      const nextDelta = prevTotal === null ? 0 : computeSafeDelta(prevTotal, row.total_bytes);
      if (nextDelta !== row.delta_bytes) {
        updateStmt.run(nextDelta, row.id);
      }
      prevTotal = row.total_bytes;
    }
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
  }
}

function seedDefaultPlanIfEmpty(db: DatabaseSync): void {
  const row = db.prepare("SELECT id FROM plan_config WHERE id = 1").get();
  if (!row) {
    const today = new Date().toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO plan_config (id, plan_name, phone_number, is_unlimited, quota_gb, purchase_date, expiry_date, source, notes, updated_at)
       VALUES (1, ?, ?, 1, NULL, ?, ?, 'estimated', ?, ?)`
    ).run(
      "MTN Home Broadband",
      "Not set",
      today,
      nextMonth,
      "Set your plan start date or sync from messages",
      Date.now()
    );
  }
}

// --- Encrypted Vault Secrets ---

export function setEncryptedSecret(key: string, plaintext: string): void {
  const db = getDb();
  const ciphertext = encryptText(plaintext, `secret:${key}`);
  db.prepare(
    `INSERT INTO vault_secrets (key, ciphertext, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`
  ).run(key, ciphertext, Date.now());
}

export function getEncryptedSecret(key: string): string | null {
  const db = getDb();
  const row = db.prepare("SELECT ciphertext FROM vault_secrets WHERE key = ?").get(key) as
    | { ciphertext: string }
    | undefined;
  if (!row) return null;
  try {
    return decryptText(row.ciphertext, `secret:${key}`);
  } catch {
    return null;
  }
}

export function deleteEncryptedSecret(key: string): void {
  const db = getDb();
  db.prepare("DELETE FROM vault_secrets WHERE key = ?").run(key);
}

export function hasEncryptedSecret(key: string): boolean {
  const db = getDb();
  const row = db.prepare("SELECT 1 as ok FROM vault_secrets WHERE key = ?").get(key);
  return Boolean(row);
}

// --- Plain Settings ---

export function getSetting(key: string, fallback: string): string {
  const db = getDb();
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, Date.now());
}

// --- App Lock State ---

export function getAppLockState(): { enabled: boolean; hash: string | null; sessionEpoch: number } {
  const hash = getEncryptedSecret("app_lock_hash");
  const epoch = Number(getSetting("session_epoch", "1")) || 1;
  return {
    enabled: Boolean(hash),
    hash,
    sessionEpoch: epoch,
  };
}

export function bumpSessionEpoch(): number {
  const next = (Number(getSetting("session_epoch", "1")) || 1) + 1;
  setSetting("session_epoch", String(next));
  return next;
}

export function getRouterHosts(): { iduHost: string; oduHost: string } {
  return {
    iduHost: getSetting("idu_host", "192.168.0.1"),
    oduHost: getSetting("odu_host", "192.168.254.1"),
  };
}

// --- Usage Samples & Trend Aggregation ---

export function recordUsageSample(input: {
  monthRxBytes: number;
  monthTxBytes: number;
  rxSpeedBps: number;
  txSpeedBps: number;
}): void {
  const db = getDb();
  const totalBytes = Math.max(0, Math.round(input.monthRxBytes + input.monthTxBytes));
  const last = db
    .prepare("SELECT ts, total_bytes FROM usage_samples ORDER BY ts DESC LIMIT 1")
    .get() as { ts: number; total_bytes: number } | undefined;

  const now = Date.now();
  // Avoid duplicate bursts under 20 seconds unless value jumped significantly
  if (last && now - last.ts < 20_000 && Math.abs(totalBytes - last.total_bytes) < 1024 * 1024) {
    return;
  }

  const delta = last ? computeSafeDelta(last.total_bytes, totalBytes) : 0;

  db.prepare(
    `INSERT INTO usage_samples (ts, month_rx_bytes, month_tx_bytes, total_bytes, delta_bytes, rx_speed_bps, tx_speed_bps)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    now,
    Math.max(0, Math.round(input.monthRxBytes)),
    Math.max(0, Math.round(input.monthTxBytes)),
    totalBytes,
    delta,
    Math.max(0, Math.round(input.rxSpeedBps)),
    Math.max(0, Math.round(input.txSpeedBps))
  );

  // Retain 365 days of samples for all-time trend views while keeping SQLite small
  const cutoff = now - 365 * 24 * 60 * 60 * 1000;
  db.prepare("DELETE FROM usage_samples WHERE ts < ?").run(cutoff);
}

export type UsageTrendRange = "24h" | "7d" | "30d" | "all";

export interface UsageTrendPoint {
  bucket: string;
  label: string;
  bytes: number;
  cumulativeBytes: number;
}

function startOfLocalDay(ts: number): Date {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function getUsageTrend(range: UsageTrendRange): {
  points: UsageTrendPoint[];
  totalPeriodBytes: number;
  dailyAverageBytes: number;
  projectedMonthlyBytes: number;
  latestMonthlyBytes: number;
  sampleCount: number;
} {
  const db = getDb();
  const now = Date.now();
  const spanMs =
    range === "24h"
      ? 24 * 60 * 60 * 1000
      : range === "7d"
        ? 7 * 24 * 60 * 60 * 1000
        : range === "30d"
          ? 30 * 24 * 60 * 60 * 1000
          : null;

  const rows = (
    spanMs !== null
      ? db
          .prepare("SELECT ts, total_bytes, delta_bytes FROM usage_samples WHERE ts >= ? ORDER BY ts ASC")
          .all(now - spanMs)
      : db
          .prepare("SELECT ts, total_bytes, delta_bytes FROM usage_samples ORDER BY ts ASC")
          .all()
  ) as Array<{ ts: number; total_bytes: number; delta_bytes: number }>;

  // Fetch the sample immediately before the window so we know the real start time of any gap
  const prevBeforeWindow =
    spanMs !== null
      ? (db
          .prepare("SELECT ts, total_bytes FROM usage_samples WHERE ts < ? ORDER BY ts DESC LIMIT 1")
          .get(now - spanMs) as { ts: number; total_bytes: number } | undefined)
      : undefined;

  const latest = db
    .prepare("SELECT total_bytes FROM usage_samples ORDER BY ts DESC LIMIT 1")
    .get() as { total_bytes: number } | undefined;

  const buckets: Array<{
    key: string;
    label: string;
    startMs: number;
    endMs: number;
    bytes: number;
    cumulativeBytes: number;
  }> = [];

  if (range === "24h") {
    const endHour = new Date(now);
    endHour.setMinutes(0, 0, 0);
    const endHourMs = endHour.getTime();
    for (let i = 23; i >= 0; i--) {
      const startMs = endHourMs - i * 3600_000;
      const d = new Date(startMs);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`;
      const label = d.toLocaleTimeString("en-US", { hour: "numeric", hour12: true });
      buckets.push({ key, label, startMs, endMs: startMs + 3600_000, bytes: 0, cumulativeBytes: 0 });
    }
  } else if (range === "7d" || range === "30d") {
    const days = range === "7d" ? 7 : 30;
    const todayStart = startOfLocalDay(now).getTime();
    for (let i = days - 1; i >= 0; i--) {
      const startMs = todayStart - i * 86400_000;
      const d = new Date(startMs);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      buckets.push({ key, label, startMs, endMs: startMs + 86400_000, bytes: 0, cumulativeBytes: 0 });
    }
  } else {
    const firstTs = rows.length > 0 ? rows[0].ts : now;
    const firstDayMs = startOfLocalDay(firstTs).getTime();
    const todayStart = startOfLocalDay(now).getTime();
    const totalDays = Math.max(1, Math.round((todayStart - firstDayMs) / 86400_000) + 1);
    const useWeekly = totalDays > 60;

    if (useWeekly) {
      const stepMs = 7 * 86400_000;
      for (let t = firstDayMs, idx = 0; t <= todayStart; t += stepMs, idx++) {
        const d = new Date(t);
        const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        buckets.push({ key: `w-${idx}`, label, startMs: t, endMs: t + stepMs, bytes: 0, cumulativeBytes: 0 });
      }
    } else {
      for (let i = 0; i < totalDays; i++) {
        const startMs = firstDayMs + i * 86400_000;
        const d = new Date(startMs);
        const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        buckets.push({ key, label, startMs, endMs: startMs + 86400_000, bytes: 0, cumulativeBytes: 0 });
      }
    }
  }

  // Distribute each sample's delta cleanly across its elapsed interval [prevTs, row.ts]
  // so offline/sleep gaps spread evenly across missed hours/days instead of creating false spikes
  let prevTs = prevBeforeWindow?.ts ?? (rows.length > 0 ? rows[0].ts : now);
  for (const row of rows) {
    const delta = Math.max(0, row.delta_bytes);
    const spanStart = Math.min(prevTs, row.ts);
    const spanEnd = row.ts;
    const gapMs = spanEnd - spanStart;

    if (delta > 0) {
      if (gapMs > 15 * 60_000) {
        for (const b of buckets) {
          const overlapStart = Math.max(spanStart, b.startMs);
          const overlapEnd = Math.min(spanEnd, b.endMs);
          if (overlapEnd > overlapStart) {
            const share = (overlapEnd - overlapStart) / gapMs;
            b.bytes += Math.round(delta * share);
            b.cumulativeBytes = Math.max(b.cumulativeBytes, row.total_bytes);
          }
        }
      } else {
        for (const b of buckets) {
          if (row.ts >= b.startMs && row.ts < b.endMs) {
            b.bytes += delta;
            b.cumulativeBytes = Math.max(b.cumulativeBytes, row.total_bytes);
            break;
          }
        }
      }
    }
    prevTs = row.ts;
  }

  const points: UsageTrendPoint[] = buckets.map((b) => ({
    bucket: b.key,
    label: b.label,
    bytes: b.bytes,
    cumulativeBytes: b.cumulativeBytes,
  }));

  const latestMonthlyBytes = latest?.total_bytes ?? 0;
  const totalPeriodBytes = points.reduce((acc, p) => acc + p.bytes, 0);

  // Calculate daily average strictly for the selected range
  let elapsedDaysInRange = 1;
  if (range === "24h") {
    elapsedDaysInRange = 1;
  } else if (range === "7d") {
    const firstKnownTs = prevBeforeWindow?.ts ?? rows[0]?.ts ?? now;
    const observedDays = (now - firstKnownTs) / 86400_000;
    elapsedDaysInRange = Math.min(7, Math.max(1, observedDays));
  } else if (range === "30d") {
    const firstKnownTs = prevBeforeWindow?.ts ?? rows[0]?.ts ?? now;
    const observedDays = (now - firstKnownTs) / 86400_000;
    elapsedDaysInRange = Math.min(30, Math.max(1, observedDays));
  } else {
    const firstKnownTs = rows[0]?.ts ?? now;
    const observedDays = (now - firstKnownTs) / 86400_000;
    elapsedDaysInRange = Math.max(1, observedDays);
  }

  const dailyAverageBytes =
    totalPeriodBytes > 0
      ? Math.round(totalPeriodBytes / elapsedDaysInRange)
      : latestMonthlyBytes > 0
        ? Math.round(latestMonthlyBytes / Math.max(1, new Date().getDate()))
        : 0;

  const projectedMonthlyBytes = dailyAverageBytes * 30;

  return {
    points,
    totalPeriodBytes,
    dailyAverageBytes,
    projectedMonthlyBytes,
    latestMonthlyBytes,
    sampleCount: rows.length,
  };
}

// --- Signal History ---

export function recordSignalSample(sample: {
  networkType: string;
  signalBars: number;
  nrBand: string | null;
  nrRsrp: number | null;
  nrRsrq: number | null;
  nrSinr: number | null;
  lteBand: string | null;
  lteRsrp: number | null;
  lteSinr: number | null;
}): void {
  const db = getDb();
  const now = Date.now();
  const last = db.prepare("SELECT ts FROM signal_samples ORDER BY ts DESC LIMIT 1").get() as
    | { ts: number }
    | undefined;
  if (last && now - last.ts < 25_000) return;

  db.prepare(
    `INSERT INTO signal_samples (ts, network_type, signal_bars, nr_band, nr_rsrp, nr_rsrq, nr_sinr, lte_band, lte_rsrp, lte_sinr)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    now,
    sample.networkType,
    sample.signalBars,
    sample.nrBand,
    sample.nrRsrp,
    sample.nrRsrq,
    sample.nrSinr,
    sample.lteBand,
    sample.lteRsrp,
    sample.lteSinr
  );

  // Keep 7 days of signal history
  db.prepare("DELETE FROM signal_samples WHERE ts < ?").run(now - 7 * 24 * 60 * 60 * 1000);
}

export function getSignalHistory(limit = 48): Array<{
  ts: number;
  networkType: string;
  signalBars: number;
  nrRsrp: number | null;
  nrSinr: number | null;
  lteRsrp: number | null;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT ts, network_type, signal_bars, nr_rsrp, nr_sinr, lte_rsrp FROM signal_samples ORDER BY ts DESC LIMIT ?"
    )
    .all(limit) as Array<{
    ts: number;
    network_type: string;
    signal_bars: number;
    nr_rsrp: number | null;
    nr_sinr: number | null;
    lte_rsrp: number | null;
  }>;
  return rows.reverse().map((r) => ({
    ts: r.ts,
    networkType: r.network_type,
    signalBars: r.signal_bars,
    nrRsrp: r.nr_rsrp,
    nrSinr: r.nr_sinr,
    lteRsrp: r.lte_rsrp,
  }));
}

// --- Device Aliases ---

export function getAllDeviceAliases(): Record<string, { nickname: string; deviceType: string }> {
  const db = getDb();
  const rows = db.prepare("SELECT mac, nickname, device_type FROM device_aliases").all() as Array<{
    mac: string;
    nickname: string;
    device_type: string;
  }>;
  const out: Record<string, { nickname: string; deviceType: string }> = {};
  for (const r of rows) {
    out[r.mac.toUpperCase()] = { nickname: r.nickname, deviceType: r.device_type };
  }
  return out;
}

export function upsertDeviceAlias(mac: string, nickname: string, deviceType = "device"): void {
  const db = getDb();
  const norm = mac.toUpperCase();
  if (!nickname.trim()) {
    db.prepare("DELETE FROM device_aliases WHERE mac = ?").run(norm);
    return;
  }
  db.prepare(
    `INSERT INTO device_aliases (mac, nickname, device_type, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(mac) DO UPDATE SET nickname = excluded.nickname, device_type = excluded.device_type, updated_at = excluded.updated_at`
  ).run(norm, nickname.trim(), deviceType, Date.now());
}

// --- Per-Device Accumulated Usage (tracks cleanly beyond ZTE's 32-bit 2.15 GB counter ceiling) ---

export function syncDeviceUsage(input: {
  mac: string;
  routerDown: number;
  routerUp: number;
  downSpeedBps: number;
  upSpeedBps: number;
  capped: boolean;
}): { downloadBytes: number; uploadBytes: number } {
  const db = getDb();
  const norm = input.mac.toUpperCase();
  const now = Date.now();
  const row = db
    .prepare(
      "SELECT acc_download_bytes, acc_upload_bytes, last_router_down, last_router_up, last_seen_ts FROM device_usage WHERE mac = ?"
    )
    .get(norm) as
    | {
        acc_download_bytes: number;
        acc_upload_bytes: number;
        last_router_down: number;
        last_router_up: number;
        last_seen_ts: number;
      }
    | undefined;

  if (!row) {
    const down = Math.max(0, Math.round(input.routerDown));
    const up = Math.max(0, Math.round(input.routerUp));
    db.prepare(
      `INSERT INTO device_usage (mac, acc_download_bytes, acc_upload_bytes, last_router_down, last_router_up, last_seen_ts)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(norm, down, up, down, up, now);
    return { downloadBytes: down, uploadBytes: up };
  }

  const elapsedSec = Math.min(30, Math.max(0, (now - row.last_seen_ts) / 1000));
  let deltaDown = 0;
  let deltaUp = 0;

  if (!input.capped && input.routerDown >= row.last_router_down) {
    deltaDown = input.routerDown - row.last_router_down;
  } else if (input.capped) {
    // Router counter is pegged at 32-bit limit; integrate live speed smoothly
    deltaDown = Math.round(Math.max(0, input.downSpeedBps) * elapsedSec);
  } else {
    // Router counter reset after reconnect/reboot
    deltaDown = Math.max(0, input.routerDown);
  }

  if (!input.capped && input.routerUp >= row.last_router_up) {
    deltaUp = input.routerUp - row.last_router_up;
  } else if (input.capped) {
    deltaUp = Math.round(Math.max(0, input.upSpeedBps) * elapsedSec);
  } else {
    deltaUp = Math.max(0, input.routerUp);
  }

  const nextDown = Math.max(row.acc_download_bytes + deltaDown, input.routerDown);
  const nextUp = Math.max(row.acc_upload_bytes + deltaUp, input.routerUp);

  db.prepare(
    `UPDATE device_usage
     SET acc_download_bytes = ?, acc_upload_bytes = ?, last_router_down = ?, last_router_up = ?, last_seen_ts = ?
     WHERE mac = ?`
  ).run(nextDown, nextUp, input.routerDown, input.routerUp, now, norm);

  return { downloadBytes: nextDown, uploadBytes: nextUp };
}

// --- Encrypted USSD History ---

export function addUssdHistory(code: string, response: string): { id: number; createdAt: number } {
  const db = getDb();
  const createdAt = Date.now();
  const placeholder = encryptText(response, `ussd:${code}:${createdAt}`);
  const result = db
    .prepare("INSERT INTO ussd_history (code, response_enc, created_at) VALUES (?, ?, ?)")
    .run(code, placeholder, createdAt);
  // Keep latest 50 entries
  db.prepare(
    "DELETE FROM ussd_history WHERE id NOT IN (SELECT id FROM ussd_history ORDER BY created_at DESC LIMIT 50)"
  ).run();
  return { id: Number(result.lastInsertRowid), createdAt };
}

export function getUssdHistory(limit = 20): Array<{
  id: number;
  code: string;
  response: string;
  createdAt: number;
}> {
  const db = getDb();
  const rows = db
    .prepare("SELECT id, code, response_enc, created_at FROM ussd_history ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Array<{ id: number; code: string; response_enc: string; created_at: number }>;

  return rows.map((r) => {
    let response = "";
    try {
      response = decryptText(r.response_enc, `ussd:${r.code}:${r.created_at}`);
    } catch {
      response = "Unable to decrypt saved reply";
    }
    return {
      id: r.id,
      code: r.code,
      response,
      createdAt: r.created_at,
    };
  });
}

// --- Encrypted SMS Cache ---

export interface CachedSmsItem {
  id: string;
  sender: string;
  body: string;
  receivedAt: string;
  isUnread: boolean;
  tag: string;
}

export function saveEncryptedSmsCache(messages: CachedSmsItem[]): void {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT INTO sms_cache (sms_id, sender_enc, body_enc, received_at, is_unread, tag, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(sms_id) DO UPDATE SET
       sender_enc = excluded.sender_enc,
       body_enc = excluded.body_enc,
       received_at = excluded.received_at,
       is_unread = excluded.is_unread,
       tag = excluded.tag,
       synced_at = excluded.synced_at`
  );
  for (const m of messages) {
    stmt.run(
      m.id,
      encryptText(m.sender, `sms:sender:${m.id}`),
      encryptText(m.body, `sms:body:${m.id}`),
      m.receivedAt,
      m.isUnread ? 1 : 0,
      m.tag,
      now
    );
  }
}

export function getEncryptedSmsCache(): CachedSmsItem[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT sms_id, sender_enc, body_enc, received_at, is_unread, tag FROM sms_cache ORDER BY CAST(sms_id AS INTEGER) DESC")
    .all() as Array<{
    sms_id: string;
    sender_enc: string;
    body_enc: string;
    received_at: string;
    is_unread: number;
    tag: string;
  }>;

  return rows.map((r) => ({
    id: r.sms_id,
    sender: safeDecrypt(r.sender_enc, `sms:sender:${r.sms_id}`),
    body: safeDecrypt(r.body_enc, `sms:body:${r.sms_id}`),
    receivedAt: r.received_at,
    isUnread: r.is_unread === 1,
    tag: r.tag,
  }));
}

function safeDecrypt(ciphertext: string, aad: string): string {
  try {
    return decryptText(ciphertext, aad);
  } catch {
    return "";
  }
}

// --- Plan Config ---

export interface PlanConfig {
  planName: string;
  phoneNumber: string;
  isUnlimited: boolean;
  quotaGb: number | null;
  purchaseDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  source: "manual" | "sms" | "estimated";
  notes: string;
  updatedAt: number;
}

export function getPlanConfig(): PlanConfig {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT plan_name, phone_number, is_unlimited, quota_gb, purchase_date, expiry_date, source, notes, updated_at FROM plan_config WHERE id = 1"
    )
    .get() as {
    plan_name: string;
    phone_number: string;
    is_unlimited: number;
    quota_gb: number | null;
    purchase_date: string;
    expiry_date: string;
    source: string;
    notes: string;
    updated_at: number;
  };
  return {
    planName: row.plan_name,
    phoneNumber: row.phone_number,
    isUnlimited: row.is_unlimited === 1,
    quotaGb: row.quota_gb,
    purchaseDate: row.purchase_date,
    expiryDate: row.expiry_date,
    source: (row.source as PlanConfig["source"]) || "manual",
    notes: row.notes,
    updatedAt: row.updated_at,
  };
}

export function updatePlanConfig(input: Omit<PlanConfig, "updatedAt">): PlanConfig {
  const db = getDb();
  const updatedAt = Date.now();
  db.prepare(
    `INSERT INTO plan_config (id, plan_name, phone_number, is_unlimited, quota_gb, purchase_date, expiry_date, source, notes, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       plan_name = excluded.plan_name,
       phone_number = excluded.phone_number,
       is_unlimited = excluded.is_unlimited,
       quota_gb = excluded.quota_gb,
       purchase_date = excluded.purchase_date,
       expiry_date = excluded.expiry_date,
       source = excluded.source,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(
    input.planName,
    input.phoneNumber,
    input.isUnlimited ? 1 : 0,
    input.quotaGb,
    input.purchaseDate,
    input.expiryDate,
    input.source,
    input.notes,
    updatedAt
  );
  return { ...input, updatedAt };
}

// --- Encrypted Calibration Backup Snapshot ---

export function saveCalibrationSnapshot(snapshot: unknown, changedCount: number): number {
  const db = getDb();
  const appliedAt = Date.now();
  const enc = encryptText(JSON.stringify(snapshot), "calibration:snapshot:v1");
  db.prepare(
    `INSERT INTO calibration_snapshots (id, snapshot_enc, applied_at, changed_count)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       snapshot_enc = excluded.snapshot_enc,
       applied_at = excluded.applied_at,
       changed_count = excluded.changed_count`
  ).run(enc, appliedAt, changedCount);
  return appliedAt;
}

export function getCalibrationSnapshot<T>(): {
  snapshot: T;
  appliedAt: number;
  changedCount: number;
} | null {
  const db = getDb();
  const row = db
    .prepare("SELECT snapshot_enc, applied_at, changed_count FROM calibration_snapshots WHERE id = 1")
    .get() as { snapshot_enc: string; applied_at: number; changed_count: number } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(decryptText(row.snapshot_enc, "calibration:snapshot:v1")) as T;
    return {
      snapshot: parsed,
      appliedAt: row.applied_at,
      changedCount: row.changed_count,
    };
  } catch {
    return null;
  }
}

export function clearCalibrationSnapshot(): void {
  const db = getDb();
  db.prepare("DELETE FROM calibration_snapshots WHERE id = 1").run();
}

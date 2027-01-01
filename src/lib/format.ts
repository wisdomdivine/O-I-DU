// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const tb = bytes / 1_000_000_000_000;
  if (tb >= 1) return `${tb.toFixed(2)} TB`;
  const gb = bytes / 1_000_000_000;
  if (gb >= 100) return `${gb.toFixed(0)} GB`;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / 1_000_000;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1_000;
  return `${Math.max(1, Math.round(kb))} KB`;
}

export function formatSpeed(bytesPerSec: number): { value: string; unit: string } {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return { value: "0.0", unit: "Mbps" };
  }
  const bitsPerSec = bytesPerSec * 8;
  if (bitsPerSec >= 1_000_000) {
    const mbps = bitsPerSec / 1_000_000;
    return { value: mbps >= 100 ? mbps.toFixed(0) : mbps.toFixed(1), unit: "Mbps" };
  }
  const kbps = bitsPerSec / 1_000;
  return { value: Math.round(kbps).toString(), unit: "Kbps" };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "Just started";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

export function formatHumanDate(isoDate: string): string {
  if (!isoDate) return "Not set";
  const parsed = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00` : isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatHumanDateTime(input: string | number): string {
  const parsed = typeof input === "number" ? new Date(input) : new Date(input);
  if (Number.isNaN(parsed.getTime())) return String(input);
  return parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function daysUntil(isoDate: string): number {
  const target = new Date(`${isoDate}T23:59:59`).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.ceil((target - Date.now()) / (24 * 60 * 60 * 1000));
}

export function daysBetween(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00`).getTime();
  const e = new Date(`${endIso}T23:59:59`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 30;
  return Math.max(1, Math.round((e - s) / (24 * 60 * 60 * 1000)));
}

export function describeSignalQuality(rsrp: number | null, sinr: number | null, bars: number): {
  label: string;
  tone: "strong" | "good" | "fair" | "weak";
} {
  if (rsrp !== null) {
    if (rsrp >= -85 && (sinr === null || sinr >= 12)) {
      return { label: "Excellent", tone: "strong" };
    }
    if (rsrp >= -95 && (sinr === null || sinr >= 6)) {
      return { label: "Very good", tone: "good" };
    }
    if (rsrp >= -105) {
      return { label: "Fair", tone: "fair" };
    }
    return { label: "Weak", tone: "weak" };
  }
  if (bars >= 4) return { label: "Excellent", tone: "strong" };
  if (bars === 3) return { label: "Good", tone: "good" };
  if (bars >= 1) return { label: "Fair", tone: "fair" };
  return { label: "Offline", tone: "weak" };
}

export function describeNetworkMode(raw: string): string {
  const upper = (raw || "").toUpperCase();
  if (upper === "ENDC" || upper.includes("5G")) return "5G";
  if (upper.includes("LTE") || upper.includes("4G")) return "4G";
  if (upper.includes("3G") || upper.includes("WCDMA")) return "3G";
  return raw || "Offline";
}

export function formatDbm(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "Unavailable";
  return `${Math.abs(Math.round(val))} dBm below zero`;
}

export function formatDbmCompact(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "None";
  // Use proper mathematical minus sign U+2212 instead of ASCII hyphen
  const sign = val < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(Math.round(val))} dBm`;
}

export function formatDb(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "None";
  const sign = val < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(val).toFixed(1)} dB`;
}

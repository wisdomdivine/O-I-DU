// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import os from "node:os";
import type { ServerType } from "@hono/node-server";
import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import { getAppLockState, getSetting, setSetting } from "../db/store.js";

function isPrivateIpv4(ip: string): boolean {
  if (ip.startsWith("192.168.")) return true;
  if (ip.startsWith("10.")) return true;
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

export function getLocalLanIps(): string[] {
  const ifaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const addr of list) {
      if (addr.family === "IPv4" && !addr.internal && isPrivateIpv4(addr.address)) {
        ips.push(addr.address);
      }
    }
  }
  // Prefer 192.168.x.x first so the primary home WiFi IP appears first
  return ips.sort((a, b) => {
    const aPref = a.startsWith("192.168.") ? 0 : 1;
    const bPref = b.startsWith("192.168.") ? 0 : 1;
    return aPref - bPref || a.localeCompare(b);
  });
}

let activeApp: Hono | null = null;
let activePort = 4719;
let lanServer: ServerType | null = null;
let boundLanIp: string | null = null;

export function initLanManager(app: Hono, port: number): void {
  activeApp = app;
  activePort = port;
  const wantLan = getSetting("lan_access", "0") === "1" || process.env.OIDU_LAN === "1";
  if (wantLan && getAppLockState().enabled) {
    startLanListener();
  }
}

export function isLanAccessEnabled(): boolean {
  return getSetting("lan_access", "0") === "1" && getAppLockState().enabled;
}

export function startLanListener(): { ok: boolean; ip: string | null; url: string | null; error?: string } {
  if (!activeApp) {
    return { ok: false, ip: null, url: null, error: "Server not initialized" };
  }
  if (!getAppLockState().enabled) {
    return {
      ok: false,
      ip: null,
      url: null,
      error: "Enable a dashboard passcode first before allowing phone access on WiFi",
    };
  }

  const ips = getLocalLanIps();
  const targetIp = ips[0] ?? null;
  if (!targetIp) {
    return {
      ok: false,
      ip: null,
      url: null,
      error: "No local WiFi network address detected on this computer",
    };
  }

  if (lanServer && boundLanIp === targetIp) {
    setSetting("lan_access", "1");
    return { ok: true, ip: targetIp, url: `http://${targetIp}:${activePort}` };
  }

  stopLanListener();

  try {
    lanServer = serve({
      fetch: activeApp.fetch,
      hostname: targetIp,
      port: activePort,
    });
    boundLanIp = targetIp;
    setSetting("lan_access", "1");
    console.log(`O-I-DU WiFi phone access active on http://${targetIp}:${activePort}`);
    return { ok: true, ip: targetIp, url: `http://${targetIp}:${activePort}` };
  } catch (err) {
    lanServer = null;
    boundLanIp = null;
    return {
      ok: false,
      ip: null,
      url: null,
      error: err instanceof Error ? err.message : "Could not bind WiFi address",
    };
  }
}

export function stopLanListener(): void {
  if (lanServer) {
    try {
      lanServer.close();
    } catch {
      // Ignore close error
    }
    lanServer = null;
    boundLanIp = null;
  }
  setSetting("lan_access", "0");
}

export function getLanStatus(): {
  enabled: boolean;
  listening: boolean;
  ip: string | null;
  port: number;
  url: string | null;
  lockRequired: boolean;
} {
  const lockEnabled = getAppLockState().enabled;
  const enabled = isLanAccessEnabled();
  const ips = getLocalLanIps();
  const ip = boundLanIp ?? ips[0] ?? null;
  return {
    enabled,
    listening: Boolean(lanServer && boundLanIp),
    ip,
    port: activePort,
    url: enabled && ip ? `http://${ip}:${activePort}` : null,
    lockRequired: !lockEnabled,
  };
}

export function isAllowedHostHeader(rawHost: string): boolean {
  const host = rawHost.toLowerCase().trim();
  if (!host) return false;
  const staticAllowed = new Set([
    "127.0.0.1",
    "localhost",
    `127.0.0.1:${activePort}`,
    `localhost:${activePort}`,
    "127.0.0.1:5173",
    "localhost:5173",
  ]);
  if (staticAllowed.has(host)) return true;

  if (isLanAccessEnabled()) {
    for (const ip of getLocalLanIps()) {
      if (host === ip || host === `${ip}:${activePort}` || host === `${ip}:5173`) {
        return true;
      }
    }
  }
  return false;
}

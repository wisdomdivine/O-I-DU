// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getRouterHosts } from "../db/store.js";

const execFileAsync = promisify(execFile);
const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;

export interface HopResult {
  id: "idu" | "odu" | "internet";
  label: string;
  host: string;
  reachable: boolean;
  latencyMs: number | null;
}

export interface LatencyReport {
  checkedAt: number;
  hops: HopResult[];
  summary: string;
}

async function pingHost(host: string): Promise<{ reachable: boolean; latencyMs: number | null }> {
  if (!IPV4_REGEX.test(host)) {
    return { reachable: false, latencyMs: null };
  }
  try {
    let binary = "ping";
    let args: string[];

    if (process.platform === "win32") {
      binary = "ping";
      args = ["-n", "1", "-w", "2500", host];
    } else if (process.platform === "darwin") {
      binary = "/sbin/ping";
      args = ["-c", "1", "-t", "3", host];
    } else {
      binary = "ping";
      args = ["-c", "1", "-W", "3", host];
    }

    const { stdout } = await execFileAsync(binary, args, { timeout: 4000 });
    // Matches macOS/Linux ("time=3.812 ms") and Windows ("time=4ms" or "time<1ms")
    const lessThanOne = /time\s*<\s*1\s*ms/i.test(stdout);
    if (lessThanOne) {
      return { reachable: true, latencyMs: 1 };
    }
    const match = stdout.match(/time[=<]\s*([\d.]+)\s*ms/i);
    const ms = match ? Math.round(Number(match[1]) * 10) / 10 : null;
    // On Windows, unreachable hosts can still exit 0 with "Destination host unreachable"
    if (/unreachable|timed out|100% loss/i.test(stdout)) {
      return { reachable: false, latencyMs: null };
    }
    return { reachable: true, latencyMs: ms };
  } catch {
    return { reachable: false, latencyMs: null };
  }
}

export async function runLatencyCheck(): Promise<LatencyReport> {
  const { iduHost, oduHost } = getRouterHosts();

  const [iduPing, oduPing, netPing] = await Promise.all([
    pingHost(iduHost),
    pingHost(oduHost),
    pingHost("8.8.8.8"),
  ]);

  const hops: HopResult[] = [
    {
      id: "idu",
      label: "Indoor WiFi",
      host: iduHost,
      reachable: iduPing.reachable,
      latencyMs: iduPing.latencyMs,
    },
    {
      id: "odu",
      label: "Outdoor unit",
      host: oduHost,
      reachable: oduPing.reachable,
      latencyMs: oduPing.latencyMs,
    },
    {
      id: "internet",
      label: "Internet",
      host: "8.8.8.8",
      reachable: netPing.reachable,
      latencyMs: netPing.latencyMs,
    },
  ];

  let summary = "All links are responding normally";
  if (!iduPing.reachable) {
    summary = "Your device cannot reach the indoor router";
  } else if (!oduPing.reachable) {
    summary = "Indoor WiFi works but the outdoor unit is unreachable";
  } else if (!netPing.reachable) {
    summary = "Both routers are online but MTN internet is not responding";
  } else if ((iduPing.latencyMs ?? 0) > 40) {
    summary = "WiFi link to your indoor router is sluggish";
  } else if ((netPing.latencyMs ?? 0) > 140) {
    summary = "Local routers are fast while MTN tower response is slow";
  }

  return {
    checkedAt: Date.now(),
    hops,
    summary,
  };
}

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
    // macOS /sbin/ping -t sets total timeout in seconds cleanly
    const args = process.platform === "darwin" ? ["-c", "1", "-t", "3", host] : ["-c", "1", "-W", "3", host];
    const { stdout } = await execFileAsync("/sbin/ping", args, { timeout: 3500 });
    const match = stdout.match(/time[=<]\s*([\d.]+)\s*ms/i);
    const ms = match ? Math.round(Number(match[1]) * 10) / 10 : null;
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

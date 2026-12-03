// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from "react";
import { motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { RefreshIcon } from "@hugeicons/core-free-icons";
import { api, type LatencyReport, type OverviewResponse, type PlanConfig } from "../lib/api";
import { describeNetworkMode, formatDuration } from "../lib/format";
import { AnimatedNumber, MiniSparkline } from "./ui/AnimatedNumber";
import { CalibrationStrip } from "./CalibrationStrip";
import { PlanCard } from "./PlanCard";
import { SignalHealthCard } from "./SignalHealthCard";
import { UsageTrendChart } from "./UsageTrendChart";

export interface SpeedSample {
  rxBps: number;
  txBps: number;
}

interface OverviewSectionProps {
  overview: OverviewResponse;
  speedHistory: SpeedSample[];
  refreshKey: number;
  onPlanUpdated: (plan: PlanConfig) => void;
  onOpenVault: () => void;
  onOpenMessages: () => void;
}

function speedParts(bytesPerSec: number): { num: number; decimals: number; unit: string } {
  const safe = Number.isFinite(bytesPerSec) && bytesPerSec > 0 ? bytesPerSec : 0;
  const bitsPerSec = safe * 8;
  if (bitsPerSec >= 1_000_000) {
    const mbps = bitsPerSec / 1_000_000;
    return { num: mbps, decimals: mbps >= 100 ? 0 : 1, unit: "Mbps" };
  }
  if (bitsPerSec >= 1_000) {
    return { num: bitsPerSec / 1_000, decimals: 0, unit: "Kbps" };
  }
  return { num: 0, decimals: 1, unit: "Mbps" };
}

function byteParts(bytes: number): { num: number; decimals: number; unit: string } {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const gb = safe / 1_000_000_000;
  if (gb >= 1) return { num: gb, decimals: gb >= 100 ? 0 : 2, unit: "GB" };
  const mb = safe / 1_000_000;
  return { num: mb, decimals: 1, unit: "MB" };
}

export function OverviewSection({
  overview,
  speedHistory,
  refreshKey,
  onPlanUpdated,
  onOpenVault,
  onOpenMessages,
}: OverviewSectionProps) {
  const [latency, setLatency] = useState<LatencyReport | null>(null);
  const [checkingLatency, setCheckingLatency] = useState(false);

  const down = speedParts(overview.odu.stats.rxSpeedBps);
  const up = speedParts(overview.odu.stats.txSpeedBps);
  const monthly = byteParts(overview.odu.stats.monthTotalBytes);
  const totalDevices =
    overview.idu.status.wirelessCount + overview.idu.status.wiredCount;

  const isOnline =
    overview.odu.public.reachable &&
    overview.odu.public.wanStatus.toLowerCase().includes("connect");

  const needsSetup =
    !overview.security.hasOduPassword || !overview.security.hasIduPassword;

  const modeLabel = describeNetworkMode(overview.odu.public.networkType);
  const statusSubtext = !overview.odu.public.reachable
    ? "Waiting for outdoor unit"
    : overview.odu.stats.sessionUptimeSec > 0
      ? `${modeLabel} active for ${formatDuration(overview.odu.stats.sessionUptimeSec)}`
      : `${modeLabel} on ${overview.odu.public.operator}`;

  const rxSpark = speedHistory.map((s) => s.rxBps);
  const txSpark = speedHistory.map((s) => s.txBps);

  async function runCheck() {
    setCheckingLatency(true);
    try {
      const report = await api.getLatency();
      setLatency(report);
    } finally {
      setCheckingLatency(false);
    }
  }

  return (
    <div className="space-y-9">
      {needsSetup ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center justify-between gap-6 rounded-3xl border border-[#F2D556] bg-[#FFF9DB] px-8 py-6"
        >
          <div>
            <h2 className="text-lg font-semibold text-[#0A0A0A]">
              Sign in once to unlock live numbers
            </h2>
            <p className="mt-1 text-sm text-[#4A4A45]">
              Save your indoor and outdoor passwords in the encrypted vault to see real download and upload speeds, monthly data, messages, and connected devices.
            </p>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={onOpenVault}
            className="rounded-full bg-[#0A0A0A] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#242422]"
          >
            Sign in now
          </motion.button>
        </motion.div>
      ) : null}

      {/* Wide 5-card real-time hero strip */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 28 }}
        className="grid grid-cols-2 gap-3.5 sm:gap-5 lg:grid-cols-5"
      >
        <div className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-white p-5 sm:p-7">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#6B6B66] sm:text-sm">Internet status</p>
            <motion.span
              animate={isOnline ? { opacity: [0.55, 1, 0.55] } : { opacity: 1 }}
              transition={{ repeat: Infinity, duration: 2.2, ease: "easeInOut" }}
              className={`h-2.5 w-2.5 rounded-full ${
                isOnline ? "bg-[#16A34A]" : "bg-[#DC2626]"
              }`}
            />
          </div>
          <div className="mt-4">
            <p className="metric-display text-2xl text-[#0A0A0A] sm:text-3xl">
              {isOnline ? "Connected" : "Offline"}
            </p>
            <p className="mt-3 text-xs text-[#6B6B66]">{statusSubtext}</p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-white p-5 sm:p-7">
          <p className="text-xs text-[#6B6B66] sm:text-sm">Download speed</p>
          <div className="mt-4">
            <div className="flex items-baseline gap-1.5">
              <AnimatedNumber
                value={down.num}
                decimals={down.decimals}
                className="metric-display text-2xl text-[#0A0A0A] sm:text-3xl"
              />
              <span className="text-xs font-medium text-[#6B6B66] sm:text-sm">{down.unit}</span>
            </div>
            <div className="mt-3">
              {overview.odu.stats.authenticated ? (
                <MiniSparkline samples={rxSpark} stroke="#0A0A0A" />
              ) : (
                <p className="text-xs text-[#6B6B66]">Sign in to stream</p>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-white p-5 sm:p-7">
          <p className="text-xs text-[#6B6B66] sm:text-sm">Upload speed</p>
          <div className="mt-4">
            <div className="flex items-baseline gap-1.5">
              <AnimatedNumber
                value={up.num}
                decimals={up.decimals}
                className="metric-display text-2xl text-[#0A0A0A] sm:text-3xl"
              />
              <span className="text-xs font-medium text-[#6B6B66] sm:text-sm">{up.unit}</span>
            </div>
            <div className="mt-3">
              {overview.odu.stats.authenticated ? (
                <MiniSparkline samples={txSpark} stroke="#D4A800" />
              ) : (
                <p className="text-xs text-[#6B6B66]">Sign in to stream</p>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-white p-5 sm:p-7">
          <p className="text-xs text-[#6B6B66] sm:text-sm">Monthly data</p>
          <div className="mt-4">
            {overview.odu.stats.authenticated ? (
              <div className="flex items-baseline gap-1.5">
                <AnimatedNumber
                  value={monthly.num}
                  decimals={monthly.decimals}
                  className="metric-display text-2xl text-[#0A0A0A] sm:text-3xl"
                />
                <span className="text-xs font-medium text-[#6B6B66] sm:text-sm">{monthly.unit}</span>
              </div>
            ) : (
              <p className="metric-display text-2xl text-[#0A0A0A] sm:text-3xl">Locked</p>
            )}
            <p className="mt-3 text-xs text-[#6B6B66]">
              {overview.plan.isUnlimited
                ? "Unlimited home broadband"
                : `${overview.plan.quotaGb ?? 0} GB allowance`}
            </p>
          </div>
        </div>

        <div className="col-span-2 flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-white p-5 sm:p-7 lg:col-span-1">
          <p className="text-xs text-[#6B6B66] sm:text-sm">Connected now</p>
          <div className="mt-4">
            <AnimatedNumber
              value={totalDevices}
              decimals={0}
              className="metric-display text-2xl text-[#0A0A0A] sm:text-3xl"
            />
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#6B6B66]">
              <span>
                {overview.idu.status.wirelessCount} WiFi and {overview.idu.status.wiredCount} wired
              </span>
              {overview.odu.stats.unreadSmsCount > 0 ? (
                <button
                  type="button"
                  onClick={onOpenMessages}
                  className="rounded-full bg-[#FFCC00] px-2.5 py-0.5 font-semibold text-[#0A0A0A]"
                >
                  {overview.odu.stats.unreadSmsCount} new
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </motion.section>

      {/* One-click calibrated setup bar with info modal and revert */}
      <CalibrationStrip />

      {/* Main row: wider Usage Trend Chart + Plan Card */}
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <UsageTrendChart
            liveMonthlyBytes={overview.odu.stats.monthTotalBytes}
            refreshKey={refreshKey}
          />
        </div>
        <div className="lg:col-span-4">
          <PlanCard plan={overview.plan} onUpdated={onPlanUpdated} />
        </div>
      </div>

      {/* Bottom row: Signal Health + 3-Hop Connection Check & Equipment */}
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <SignalHealthCard
            oduPublic={overview.odu.public}
            history={overview.signalHistory}
          />
        </div>

        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.18 }}
          className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-8 lg:col-span-6"
        >
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#6B6B66]">Connection check</p>
                <h2 className="mt-2 text-xl font-semibold text-[#0A0A0A]">
                  Both units at a glance
                </h2>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={runCheck}
                disabled={checkingLatency}
                className="inline-flex items-center gap-2 rounded-full border border-[#E5E5E0] bg-white px-4 py-2 text-xs font-semibold text-[#0A0A0A] transition-colors hover:border-[#0A0A0A] disabled:opacity-50"
              >
                <motion.span
                  animate={checkingLatency ? { rotate: 360 } : { rotate: 0 }}
                  transition={checkingLatency ? { repeat: Infinity, duration: 0.85, ease: "linear" } : {}}
                  className="inline-flex"
                >
                  <HugeiconsIcon icon={RefreshIcon} size={14} strokeWidth={1.8} />
                </motion.span>
                {checkingLatency ? "Testing..." : "Test speed hops"}
              </motion.button>
            </div>

            <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#ECECE8] bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#6B6B66]">Outdoor antenna</span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      overview.odu.public.reachable ? "bg-[#16A34A]" : "bg-[#DC2626]"
                    }`}
                  />
                </div>
                <p className="mt-2 text-base font-semibold text-[#0A0A0A]">
                  {overview.odu.stats.modelName || "G5FA"}
                </p>
                <p className="mt-1 text-xs text-[#6B6B66] tabular-num">{overview.odu.host}</p>
              </div>

              <div className="rounded-2xl border border-[#ECECE8] bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#6B6B66]">Indoor WiFi</span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      overview.idu.status.reachable ? "bg-[#16A34A]" : "bg-[#DC2626]"
                    }`}
                  />
                </div>
                <p className="mt-2 text-base font-semibold text-[#0A0A0A]">
                  {overview.idu.status.modelName || "MF296A"}
                </p>
                <p className="mt-1 text-xs text-[#6B6B66] tabular-num">{overview.idu.host}</p>
              </div>
            </div>

            {latency ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-5 rounded-2xl border border-[#ECECE8] bg-white p-5"
              >
                <div className="grid grid-cols-3 gap-4">
                  {latency.hops.map((hop) => (
                    <div key={hop.id}>
                      <p className="text-xs text-[#6B6B66]">{hop.label}</p>
                      <p className="mt-1 text-base font-semibold text-[#0A0A0A] tabular-num">
                        {hop.reachable
                          ? hop.latencyMs !== null
                            ? `${hop.latencyMs} ms`
                            : "Online"
                          : "Offline"}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-xs text-[#6B6B66]">{latency.summary}</p>
              </motion.div>
            ) : (
              <p className="mt-5 text-xs leading-relaxed text-[#6B6B66]">
                Run a quick hop test whenever pages feel slow to see whether the delay is your indoor WiFi, the outdoor unit, or MTN.
              </p>
            )}
          </div>
        </motion.section>
      </div>
    </div>
  );
}

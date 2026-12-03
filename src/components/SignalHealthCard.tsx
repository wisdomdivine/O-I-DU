// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import type { OverviewResponse, SignalHistoryPoint } from "../lib/api";
import {
  describeNetworkMode,
  describeSignalQuality,
  formatDb,
  formatDbmCompact,
} from "../lib/format";

interface SignalHealthCardProps {
  oduPublic: OverviewResponse["odu"]["public"];
  history: SignalHistoryPoint[];
}

export function SignalHealthCard({ oduPublic, history }: SignalHealthCardProps) {
  const [expanded, setExpanded] = useState(false);

  const primaryRsrp = oduPublic.nr.rsrp ?? oduPublic.lte.rsrp;
  const primarySinr = oduPublic.nr.sinr ?? oduPublic.lte.sinr;
  const quality = describeSignalQuality(primaryRsrp, primarySinr, oduPublic.signalBars);
  const mode = describeNetworkMode(oduPublic.networkType);

  // Build simple signal strength sparkline from history (RSRP mapped from -115..-70)
  const sparkPoints = history
    .map((h) => h.nrRsrp ?? h.lteRsrp)
    .filter((v): v is number => v !== null);

  const sparkPath = (() => {
    if (sparkPoints.length < 2) return "";
    const w = 260;
    const h = 44;
    const step = w / (sparkPoints.length - 1);
    return sparkPoints
      .map((val, i) => {
        const norm = Math.min(1, Math.max(0, (val - -115) / (-70 - -115)));
        const x = i * step;
        const y = h - 4 - norm * (h - 8);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  })();

  const toneBadge =
    quality.tone === "strong"
      ? "bg-[#FFF9DB] text-[#0A0A0A]"
      : quality.tone === "good"
        ? "bg-[#ECECE8] text-[#0A0A0A]"
        : quality.tone === "fair"
          ? "bg-[#FEF3C7] text-[#92400E]"
          : "bg-[#FEE2E2] text-[#991B1B]";

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.14 }}
      className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-8"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#6B6B66]">Outdoor signal quality</p>
          <div className="mt-3 flex items-center gap-3">
            <span className="metric-display text-3xl text-[#0A0A0A]">{quality.label}</span>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${toneBadge}`}>
              {mode}
            </span>
          </div>
          <p className="mt-2 text-sm text-[#6B6B66]">
            {oduPublic.reachable ? oduPublic.operator : "Outdoor antenna unreachable"}
          </p>
        </div>

        {/* Animated 5-bar signal meter */}
        <div className="flex h-10 items-end gap-1.5 pt-2" aria-label="Signal strength">
          {[1, 2, 3, 4, 5].map((bar) => {
            const active = bar <= oduPublic.signalBars;
            return (
              <motion.span
                key={bar}
                initial={{ scaleY: 0.3 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: bar * 0.05, type: "spring", stiffness: 380, damping: 24 }}
                style={{ height: `${bar * 7 + 4}px`, transformOrigin: "bottom" }}
                className={`w-2 rounded-full ${active ? "bg-[#0A0A0A]" : "bg-[#E2E2DC]"}`}
              />
            );
          })}
        </div>
      </div>

      {/* Sparkline + Band summary */}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-6 border-t border-[#ECECE8] pt-6">
        <div className="flex flex-wrap items-center gap-8">
          <div>
            <p className="text-xs text-[#6B6B66]">5G band</p>
            <p className="mt-1 text-sm font-semibold text-[#0A0A0A]">
              {oduPublic.nr.band
                ? `${oduPublic.nr.band}${oduPublic.nr.bandwidthMhz ? ` at ${oduPublic.nr.bandwidthMhz} MHz` : ""}`
                : "Not active"}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#6B6B66]">4G anchor</p>
            <p className="mt-1 text-sm font-semibold text-[#0A0A0A]">
              {oduPublic.lte.band ? `Band ${oduPublic.lte.band}` : "Standby"}
            </p>
          </div>
        </div>

        {sparkPath ? (
          <svg viewBox="0 0 260 44" className="h-11 w-44">
            <motion.path
              d={sparkPath}
              fill="none"
              stroke="#0A0A0A"
              strokeWidth="2"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.6 }}
            />
          </svg>
        ) : null}
      </div>

      {/* Expandable technical RF metrics */}
      <div className="mt-5">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#6B6B66] transition-colors hover:text-[#0A0A0A]"
        >
          <span>{expanded ? "Hide radio readings" : "Show radio readings"}</span>
          <motion.span
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 28 }}
            className="inline-flex"
          >
            <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
          </motion.span>
        </button>

        <AnimatePresence>
          {expanded ? (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="overflow-hidden"
            >
              <div className="mt-5 grid grid-cols-2 gap-4 rounded-2xl border border-[#ECECE8] bg-white p-5 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-[#6B6B66]">5G strength</p>
                  <p className="mt-1 text-sm font-semibold text-[#0A0A0A] tabular-num">
                    {formatDbmCompact(oduPublic.nr.rsrp)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B6B66]">5G clarity</p>
                  <p className="mt-1 text-sm font-semibold text-[#0A0A0A] tabular-num">
                    {formatDb(oduPublic.nr.sinr)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B6B66]">4G strength</p>
                  <p className="mt-1 text-sm font-semibold text-[#0A0A0A] tabular-num">
                    {formatDbmCompact(oduPublic.lte.rsrp)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B6B66]">Tower cell</p>
                  <p className="mt-1 text-sm font-semibold text-[#0A0A0A] tabular-num">
                    {oduPublic.lte.cellId || "Unavailable"}
                  </p>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

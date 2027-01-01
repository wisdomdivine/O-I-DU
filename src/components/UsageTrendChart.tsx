// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { api, type UsageTrendRange, type UsageTrendResponse } from "../lib/api";
import { formatBytes } from "../lib/format";
import { CustomDropdown, type DropdownOption } from "./ui/CustomDropdown";

const RANGE_OPTIONS: DropdownOption<UsageTrendRange>[] = [
  { value: "24h", label: "Past 24 hours", description: "Hourly data consumption" },
  { value: "7d", label: "Past 7 days", description: "Daily data consumption" },
  { value: "30d", label: "Past 30 days", description: "Full month view" },
  { value: "all", label: "All time", description: "Complete tracked history" },
];

const RANGE_SUBLABELS: Record<UsageTrendRange, string> = {
  "24h": "used in past 24 hours",
  "7d": "used in past 7 days",
  "30d": "used in past 30 days",
  all: "used all time",
};

interface UsageTrendChartProps {
  liveMonthlyBytes: number;
  refreshKey: number;
}

export function UsageTrendChart({ liveMonthlyBytes, refreshKey }: UsageTrendChartProps) {
  const [range, setRange] = useState<UsageTrendRange>("7d");
  const [data, setData] = useState<UsageTrendResponse | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getUsageTrend(range)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [range, refreshKey]);

  const points = data?.points ?? [];
  const maxVal = useMemo(() => {
    const peak = Math.max(...points.map((p) => p.bytes), 0);
    return peak > 0 ? peak : 1;
  }, [points]);

  const chartWidth = 600;
  const chartHeight = 175;
  const padX = 8;
  const padTop = 18;
  const padBottom = 10;
  const usableH = chartHeight - padTop - padBottom;

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    const step = points.length > 1 ? (chartWidth - padX * 2) / (points.length - 1) : 0;
    return points.map((p, i) => {
      const x = padX + i * step;
      const ratio = p.bytes / maxVal;
      const y = padTop + usableH * (1 - ratio);
      return { x, y, point: p };
    });
  }, [points, maxVal, usableH]);

  const linePath = useMemo(() => {
    if (coords.length === 0) return "";
    if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
    let d = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const cx = (prev.x + curr.x) / 2;
      d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    return d;
  }, [coords]);

  const areaPath = useMemo(() => {
    if (!linePath || coords.length === 0) return "";
    const last = coords[coords.length - 1];
    const first = coords[0];
    return `${linePath} L ${last.x} ${chartHeight} L ${first.x} ${chartHeight} Z`;
  }, [linePath, coords]);

  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const periodBytes = data?.totalPeriodBytes ?? 0;
  const headlineBytes =
    periodBytes > 0 ? periodBytes : liveMonthlyBytes > 0 ? liveMonthlyBytes : (data?.latestMonthlyBytes ?? 0);
  const headlineLabel = periodBytes > 0 ? RANGE_SUBLABELS[range] : "used this month";

  function handleTouchScrub(clientX: number, rect: DOMRect) {
    if (coords.length === 0 || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const idx = Math.min(coords.length - 1, Math.round(ratio * (coords.length - 1)));
    setHoveredIdx(idx);
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.05 }}
      className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6 sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 sm:gap-6">
        <div>
          <p className="text-sm font-medium text-[#6B6B66]">Data usage trend</p>
          <div className="mt-3 flex flex-wrap items-baseline gap-3 sm:gap-4">
            <span className="metric-display text-3xl text-[#0A0A0A] sm:text-4xl">
              {activePoint ? formatBytes(activePoint.point.bytes) : formatBytes(headlineBytes)}
            </span>
            <span className="text-sm text-[#6B6B66]">
              {activePoint ? activePoint.point.label : headlineLabel}
            </span>
          </div>
        </div>

        <div className="w-44 sm:w-48">
          <CustomDropdown
            compact
            value={range}
            options={RANGE_OPTIONS}
            onChange={(next) => {
              setHoveredIdx(null);
              setRange(next);
            }}
          />
        </div>
      </div>

      {/* Smooth SVG area trend chart with mouse hover and touch scrubbing */}
      <div className="relative mt-7 sm:mt-8">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-40 w-full touch-pan-y overflow-visible sm:h-44"
          onMouseLeave={() => setHoveredIdx(null)}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (touch) handleTouchScrub(touch.clientX, e.currentTarget.getBoundingClientRect());
          }}
          onTouchMove={(e) => {
            const touch = e.touches[0];
            if (touch) handleTouchScrub(touch.clientX, e.currentTarget.getBoundingClientRect());
          }}
          onTouchEnd={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="mtnUsageFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFCC00" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#FFCC00" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Subtle baseline */}
          <line
            x1={padX}
            y1={chartHeight - padBottom}
            x2={chartWidth - padX}
            y2={chartHeight - padBottom}
            stroke="#E5E5E0"
            strokeWidth="1"
          />

          {areaPath ? (
            <motion.path
              key={`area-${range}-${data?.sampleCount ?? 0}`}
              d={areaPath}
              fill="url(#mtnUsageFill)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.45 }}
            />
          ) : null}

          {linePath ? (
            <motion.path
              key={`line-${range}-${data?.sampleCount ?? 0}`}
              d={linePath}
              fill="none"
              stroke="#0A0A0A"
              strokeWidth="2.2"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0.3 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            />
          ) : null}

          {activePoint ? (
            <g>
              <line
                x1={activePoint.x}
                y1={padTop}
                x2={activePoint.x}
                y2={chartHeight - padBottom}
                stroke="#0A0A0A"
                strokeOpacity="0.2"
                strokeDasharray="3 3"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="6"
                fill="#FFCC00"
                stroke="#0A0A0A"
                strokeWidth="2"
              />
            </g>
          ) : null}

          {/* Invisible hover columns for effortless scrubbing */}
          {coords.map((c, i) => {
            const colW = coords.length > 1 ? chartWidth / coords.length : chartWidth;
            return (
              <rect
                key={c.point.bucket}
                x={Math.max(0, c.x - colW / 2)}
                y={0}
                width={colW}
                height={chartHeight}
                fill="transparent"
                onMouseEnter={() => setHoveredIdx(i)}
              />
            );
          })}
        </svg>

        {/* Sparse clean axis labels */}
        {points.length > 0 ? (
          <div className="mt-3 flex items-center justify-between text-xs text-[#6B6B66]">
            <span>{points[0]?.label}</span>
            <span>{points[Math.floor(points.length / 2)]?.label}</span>
            <span>{points[points.length - 1]?.label}</span>
          </div>
        ) : null}
      </div>

      {/* Bottom stats row with clean whitespace */}
      <div className="mt-7 grid grid-cols-3 gap-4 border-t border-[#ECECE8] pt-6 sm:mt-8 sm:gap-6">
        <div>
          <p className="text-xs text-[#6B6B66]">Daily average</p>
          <p className="mt-1.5 text-base font-semibold text-[#0A0A0A] tabular-num sm:text-lg">
            {formatBytes(data?.dailyAverageBytes ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#6B6B66]">Monthly pace</p>
          <p className="mt-1.5 text-base font-semibold text-[#0A0A0A] tabular-num sm:text-lg">
            {formatBytes(data?.projectedMonthlyBytes ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#6B6B66]">Samples logged</p>
          <p className="mt-1.5 text-base font-semibold text-[#0A0A0A] tabular-num sm:text-lg">
            {data?.sampleCount ?? 0}
          </p>
        </div>
      </div>

      {(data?.sampleCount ?? 0) < 3 ? (
        <p className="mt-5 text-xs leading-relaxed text-[#6B6B66]">
          Your local tracker saves a fresh usage point every minute while running. Trend history builds automatically as you browse.
        </p>
      ) : null}
    </motion.section>
  );
}

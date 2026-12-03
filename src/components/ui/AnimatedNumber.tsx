// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useState } from "react";
import { useMotionValue, useSpring } from "framer-motion";

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  className?: string;
}

export function AnimatedNumber({
  value,
  decimals = 1,
  className = "",
}: AnimatedNumberProps) {
  const safeVal = Number.isFinite(value) ? value : 0;
  const mv = useMotionValue(safeVal);
  const spring = useSpring(mv, { stiffness: 180, damping: 26, mass: 0.6 });
  const [display, setDisplay] = useState(safeVal.toFixed(decimals));

  useEffect(() => {
    mv.set(safeVal);
  }, [safeVal, mv]);

  useEffect(() => {
    const unsub = spring.on("change", (latest) => {
      const clamped = Math.max(0, latest);
      setDisplay(decimals === 0 ? Math.round(clamped).toString() : clamped.toFixed(decimals));
    });
    return () => unsub();
  }, [spring, decimals]);

  return <span className={`tabular-num ${className}`}>{display}</span>;
}

interface MiniSparklineProps {
  samples: number[];
  stroke?: string;
  height?: number;
}

export function MiniSparkline({
  samples,
  stroke = "#0A0A0A",
  height = 24,
}: MiniSparklineProps) {
  const width = 120;
  if (samples.length < 2) {
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="h-6 w-full opacity-25">
        <line x1="0" y1={height - 3} x2={width} y2={height - 3} stroke={stroke} strokeWidth="1.5" />
      </svg>
    );
  }

  const peak = Math.max(...samples, 1);
  const step = width / (samples.length - 1);
  const points = samples.map((val, i) => {
    const x = i * step;
    const y = height - 3 - (val / peak) * (height - 6);
    return { x, y };
  });

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-6 w-full overflow-visible">
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

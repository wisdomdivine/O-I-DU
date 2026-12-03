// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { motion } from "framer-motion";

interface MtnLogoProps {
  size?: "sm" | "md" | "lg";
}

export function MtnLogo({ size = "md" }: MtnLogoProps) {
  const dims =
    size === "sm"
      ? "h-8 px-2.5"
      : size === "lg"
        ? "h-12 px-4"
        : "h-9 px-3";
  const imgClass =
    size === "sm" ? "h-4 w-auto" : size === "lg" ? "h-6 w-auto" : "h-5 w-auto";

  return (
    <motion.div
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 420, damping: 28 }}
      className={`inline-flex items-center justify-center rounded-full bg-[#FFCC00] select-none ${dims}`}
    >
      <img
        src="/mtn-logo.svg"
        alt="MTN"
        className={imgClass}
        draggable={false}
      />
    </motion.div>
  );
}

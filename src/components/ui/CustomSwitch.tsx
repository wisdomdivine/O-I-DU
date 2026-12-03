// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { motion } from "framer-motion";

interface CustomSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
}

export function CustomSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: CustomSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      {label || description ? (
        <div>
          {label ? <div className="text-sm font-medium text-[#0A0A0A]">{label}</div> : null}
          {description ? <div className="mt-0.5 text-xs text-[#6B6B66]">{description}</div> : null}
        </div>
      ) : null}

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
          checked ? "bg-[#FFCC00]" : "bg-[#E5E5E0]"
        } ${disabled ? "opacity-50" : ""}`}
      >
        <motion.span
          layout
          transition={{ type: "spring", stiffness: 520, damping: 32 }}
          className={`block h-5 w-5 rounded-full bg-[#0A0A0A] shadow-sm ${
            checked ? "ml-auto" : "mr-auto"
          }`}
        />
      </button>
    </div>
  );
}

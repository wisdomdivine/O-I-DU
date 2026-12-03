// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, Tick02Icon } from "@hugeicons/core-free-icons";

export interface DropdownOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

interface CustomDropdownProps<T extends string = string> {
  label?: string;
  value: T;
  options: DropdownOption<T>[];
  onChange: (next: T) => void;
  placeholder?: string;
  compact?: boolean;
  align?: "left" | "right";
}

export function CustomDropdown<T extends string = string>({
  label,
  value,
  options,
  onChange,
  placeholder = "Select an option",
  compact = false,
  align = "right",
}: CustomDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className="relative space-y-2">
      {label ? (
        <span className="block text-sm font-medium text-[#0A0A0A]">{label}</span>
      ) : null}

      <motion.button
        type="button"
        whileTap={{ scale: 0.99 }}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-3 border text-left transition-colors ${
          compact
            ? "rounded-full px-4 py-2 text-sm font-medium"
            : "rounded-2xl px-4 py-3 text-[15px]"
        } ${
          open
            ? "border-[#0A0A0A] bg-white"
            : "border-[#E5E5E0] bg-[#F8F8F6] hover:border-[#D4D4CE]"
        }`}
      >
        <span className={selected ? "text-[#0A0A0A]" : "text-[#9C9C95]"}>
          {selected?.label ?? placeholder}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 28 }}
          className="inline-flex text-[#6B6B66]"
        >
          <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.8} />
        </motion.span>
      </motion.button>

      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 460, damping: 32 }}
            className={`absolute z-50 mt-2 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#ECECE8] bg-white p-1.5 shadow-[0_18px_45px_rgba(0,0,0,0.08)] ${
              compact
                ? align === "left"
                  ? "left-0 min-w-[220px]"
                  : "right-0 min-w-[220px]"
                : "left-0 right-0"
            }`}
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                    active ? "bg-[#FFF9DB] text-[#0A0A0A]" : "text-[#0A0A0A] hover:bg-[#F8F8F6]"
                  }`}
                >
                  <div>
                    <div className="text-sm font-medium">{opt.label}</div>
                    {opt.description ? (
                      <div className="mt-0.5 text-xs text-[#6B6B66]">{opt.description}</div>
                    ) : null}
                  </div>
                  {active ? (
                    <span className="inline-flex text-[#0A0A0A]">
                      <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2} />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

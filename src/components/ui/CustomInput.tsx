// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useId, useState, type InputHTMLAttributes } from "react";
import { motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { EyeIcon, ViewOffSlashIcon } from "@hugeicons/core-free-icons";

interface CustomInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  hint?: string;
  error?: string;
  allowReveal?: boolean;
}

export function CustomInput({
  label,
  hint,
  error,
  allowReveal = false,
  type = "text",
  className = "",
  ...rest
}: CustomInputProps) {
  const autoId = useId();
  const inputId = rest.id ?? autoId;
  const inputName = rest.name ?? inputId;
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const isPassword = type === "password";
  const effectiveType = isPassword && allowReveal && revealed ? "text" : type;

  return (
    <div className="space-y-2">
      {label ? (
        <label htmlFor={inputId} className="block text-sm font-medium text-[#0A0A0A]">
          {label}
        </label>
      ) : null}

      <motion.div
        animate={{
          borderColor: error ? "#DC2626" : focused ? "#0A0A0A" : "#E5E5E0",
          backgroundColor: focused ? "#FFFFFF" : "#F8F8F6",
        }}
        transition={{ duration: 0.18 }}
        className="relative flex items-center rounded-2xl border px-4 py-3"
      >
        <input
          {...rest}
          id={inputId}
          name={inputName}
          autoComplete={rest.autoComplete ?? (isPassword ? "current-password" : "off")}
          type={effectiveType}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          className={`w-full bg-transparent text-[15px] text-[#0A0A0A] placeholder:text-[#9C9C95] focus:outline-none ${className}`}
        />

        {isPassword && allowReveal ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? "Hide password" : "Show password"}
            className="ml-2 inline-flex items-center justify-center rounded-full p-1 text-[#6B6B66] transition-colors hover:text-[#0A0A0A]"
          >
            <HugeiconsIcon
              icon={revealed ? ViewOffSlashIcon : EyeIcon}
              size={18}
              strokeWidth={1.75}
            />
          </button>
        ) : null}
      </motion.div>

      {error ? (
        <p className="text-xs font-medium text-[#DC2626]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#6B6B66]">{hint}</p>
      ) : null}
    </div>
  );
}

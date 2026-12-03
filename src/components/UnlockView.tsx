// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { LockPasswordIcon } from "@hugeicons/core-free-icons";
import { api } from "../lib/api";
import { CustomInput } from "./ui/CustomInput";
import { MtnLogo } from "./ui/MtnLogo";

interface UnlockViewProps {
  onUnlocked: () => void;
}

export function UnlockView({ onUnlocked }: UnlockViewProps) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!passcode.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.unlock(passcode);
      setPasscode("");
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlock dashboard");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-6 py-16">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 340, damping: 30 }}
        className="w-full max-w-md rounded-3xl border border-[#ECECE8] bg-white p-10 shadow-[0_24px_70px_rgba(0,0,0,0.05)]"
      >
        <div className="flex items-center justify-between">
          <MtnLogo size="md" />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F8F6] px-3 py-1.5 text-xs font-medium text-[#6B6B66]">
            <HugeiconsIcon icon={LockPasswordIcon} size={14} strokeWidth={1.8} />
            Vault locked
          </span>
        </div>

        <h1 className="mt-8 text-3xl font-semibold text-[#0A0A0A]">
          Welcome back
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#6B6B66]">
          Enter your dashboard passcode to unlock encrypted router credentials and live controls.
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-6">
          <CustomInput
            type="password"
            label="Dashboard passcode"
            placeholder="Enter your passcode"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            allowReveal
            autoFocus
            error={error}
          />

          <motion.button
            type="submit"
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            disabled={busy || !passcode.trim()}
            className="w-full rounded-full bg-[#FFCC00] px-6 py-3.5 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#F2C200] disabled:opacity-50"
          >
            {busy ? "Unlocking..." : "Unlock dashboard"}
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
}

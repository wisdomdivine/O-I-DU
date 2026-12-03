// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { AnimatePresence, motion } from "framer-motion";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={busy ? undefined : onCancel}
            className="absolute inset-0 bg-black/25 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className="relative z-10 w-full max-w-md rounded-3xl border border-[#ECECE8] bg-white p-8 shadow-[0_24px_70px_rgba(0,0,0,0.12)]"
          >
            <h3 className="text-xl font-semibold text-[#0A0A0A]">{title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-[#6B6B66]">{description}</p>

            <div className="mt-8 flex items-center justify-end gap-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={busy}
                onClick={onCancel}
                className="rounded-full bg-[#F8F8F6] px-5 py-2.5 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#ECECE8]"
              >
                Cancel
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={busy}
                onClick={onConfirm}
                className={`rounded-full px-5 py-2.5 text-sm font-semibold transition-colors ${
                  destructive
                    ? "bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                    : "bg-[#FFCC00] text-[#0A0A0A] hover:bg-[#F2C200]"
                } disabled:opacity-50`}
              >
                {busy ? "Working..." : confirmLabel}
              </motion.button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

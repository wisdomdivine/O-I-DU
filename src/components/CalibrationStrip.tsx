// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  InformationCircleIcon,
  RotateLeft01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { api, type CalibrationState } from "../lib/api";
import { formatHumanDateTime } from "../lib/format";
import { ConfirmModal } from "./ui/ConfirmModal";

export function CalibrationStrip() {
  const [state, setState] = useState<CalibrationState | null>(null);
  const [loading, setLoading] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);
  const [confirmRevertOpen, setConfirmRevertOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackTone, setFeedbackTone] = useState<"ok" | "err">("ok");

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getCalibration();
      setState(res);
    } catch {
      // Quietly ignore if router is transiently unreachable
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  async function handleConfirmApply() {
    setApplying(true);
    setFeedback("");
    try {
      const res = await api.applyCalibration();
      setState(res.state);
      setConfirmApplyOpen(false);
      if (res.errors.length > 0) {
        setFeedbackTone("err");
        setFeedback(
          `Applied ${res.applied.length} settings with ${res.errors.length} warning. You can revert anytime.`
        );
      } else if (res.applied.length === 0) {
        setFeedbackTone("ok");
        setFeedback("Both routers were already calibrated.");
      } else {
        setFeedbackTone("ok");
        setFeedback(
          `Applied ${res.applied.length} calibrated ${res.applied.length === 1 ? "setting" : "settings"} and saved an encrypted backup.`
        );
      }
    } catch (err) {
      setFeedbackTone("err");
      setFeedback(err instanceof Error ? err.message : "Could not calibrate routers");
      setConfirmApplyOpen(false);
    } finally {
      setApplying(false);
    }
  }

  async function handleConfirmRevert() {
    setReverting(true);
    setFeedback("");
    try {
      const res = await api.revertCalibration();
      setState(res.state);
      setConfirmRevertOpen(false);
      if (res.errors.length > 0) {
        setFeedbackTone("err");
        setFeedback("Restored settings with a warning. Check your router status.");
      } else {
        setFeedbackTone("ok");
        setFeedback("Previous router settings restored cleanly.");
      }
    } catch (err) {
      setFeedbackTone("err");
      setFeedback(err instanceof Error ? err.message : "Could not restore backup");
      setConfirmRevertOpen(false);
    } finally {
      setReverting(false);
    }
  }

  const pendingItems = (state?.items ?? []).filter((i) => !i.alreadyOptimal);

  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.03 }}
        className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] px-6 py-5 sm:px-8 sm:py-6"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold text-[#0A0A0A]">Calibrated setup</h2>
              {state ? (
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    state.allOptimal
                      ? "bg-white text-[#0A0A0A] border border-[#E5E5E0]"
                      : "bg-[#FFF9DB] text-[#0A0A0A]"
                  }`}
                >
                  {state.allOptimal
                    ? "All 8 checks optimal"
                    : `${state.changesNeeded} ${state.changesNeeded === 1 ? "improvement" : "improvements"} ready`}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-sm text-[#6B6B66]">
              {loading && !state
                ? "Checking your outdoor antenna and indoor WiFi settings..."
                : state?.allOptimal
                  ? "Both routers match our tested speed, WiFi channel, and firewall baseline."
                  : "Apply tested 5G network, WiFi channel, reach, and firewall settings in one click with automatic backup."}
            </p>
            {feedback ? (
              <p
                className={`mt-2 text-xs font-medium ${
                  feedbackTone === "err" ? "text-[#DC2626]" : "text-[#15803D]"
                }`}
              >
                {feedback}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
            {/* 'i' Info button */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                setInfoOpen(true);
                void loadState();
              }}
              aria-label="What calibrated setup changes"
              title="See every calibrated setting"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#0A0A0A] transition-colors hover:border-[#0A0A0A]"
            >
              <HugeiconsIcon icon={InformationCircleIcon} size={18} strokeWidth={1.8} />
            </motion.button>

            {/* Revert button whenever an encrypted backup snapshot exists */}
            {state?.hasSnapshot ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => setConfirmRevertOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#0A0A0A] transition-colors hover:border-[#0A0A0A]"
              >
                <HugeiconsIcon icon={RotateLeft01Icon} size={15} strokeWidth={1.8} />
                Revert
              </motion.button>
            ) : null}

            {/* Primary one-click hot button */}
            <motion.button
              type="button"
              whileHover={{ scale: state?.allOptimal ? 1 : 1.02 }}
              whileTap={{ scale: 0.97 }}
              disabled={loading || !state || state.allOptimal}
              onClick={() => setConfirmApplyOpen(true)}
              className={`inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors ${
                state?.allOptimal
                  ? "border border-[#E5E5E0] bg-white text-[#6B6B66]"
                  : "bg-[#FFCC00] text-[#0A0A0A] hover:bg-[#F2C200]"
              } disabled:opacity-65`}
            >
              {state?.allOptimal ? (
                <>
                  <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={2} />
                  Calibrated
                </>
              ) : (
                "Calibrate setup"
              )}
            </motion.button>
          </div>
        </div>
      </motion.section>

      {/* 'i' Info explanation modal */}
      <AnimatePresence>
        {infoOpen ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setInfoOpen(false)}
              className="absolute inset-0 bg-black/25 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              className="relative z-10 max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#ECECE8] bg-white p-6 shadow-[0_24px_70px_rgba(0,0,0,0.12)] sm:p-9"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-2xl font-semibold text-[#0A0A0A]">
                    What calibrated setup does
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#6B6B66]">
                    These 8 settings tune your outdoor 5G modem and indoor WiFi router for faster speeds, cleaner WiFi channels, and stronger security without changing your WiFi name or password.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoOpen(false)}
                  aria-label="Close explanation"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F8F8F6] text-[#0A0A0A] hover:bg-[#ECECE8]"
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.8} />
                </button>
              </div>

              <div className="mt-7 space-y-3">
                {(state?.items ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-[#ECECE8] bg-[#F8F8F6] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-[#0A0A0A]">{item.title}</span>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#6B6B66]">
                          {item.unit}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-3 py-0.5 text-[11px] font-semibold ${
                          item.alreadyOptimal
                            ? "bg-white text-[#15803D]"
                            : "bg-[#FFCC00] text-[#0A0A0A]"
                        }`}
                      >
                        {item.alreadyOptimal ? "Already optimal" : "Will update"}
                      </span>
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-[#6B6B66]">
                      {item.explanation}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-5 text-xs">
                      <span className="text-[#6B6B66]">
                        Now <strong className="font-semibold text-[#0A0A0A]">{item.currentLabel}</strong>
                      </span>
                      {!item.alreadyOptimal ? (
                        <span className="text-[#6B6B66]">
                          Target <strong className="font-semibold text-[#0A0A0A]">{item.targetLabel}</strong>
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-[#ECECE8] pt-6">
                <p className="text-xs text-[#6B6B66]">
                  An encrypted backup of your current router settings is saved automatically before anything changes.
                </p>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInfoOpen(false)}
                    className="rounded-full bg-[#F8F8F6] px-5 py-2.5 text-sm font-semibold text-[#0A0A0A] hover:bg-[#ECECE8]"
                  >
                    Close
                  </button>
                  {state && !state.allOptimal ? (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={() => {
                        setInfoOpen(false);
                        setConfirmApplyOpen(true);
                      }}
                      className="rounded-full bg-[#FFCC00] px-5 py-2.5 text-sm font-semibold text-[#0A0A0A] hover:bg-[#F2C200]"
                    >
                      Calibrate now
                    </motion.button>
                  ) : null}
                </div>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Custom confirmation modal before applying */}
      <AnimatePresence>
        {confirmApplyOpen ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={applying ? undefined : () => setConfirmApplyOpen(false)}
              className="absolute inset-0 bg-black/25 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              className="relative z-10 w-full max-w-lg rounded-3xl border border-[#ECECE8] bg-white p-7 shadow-[0_24px_70px_rgba(0,0,0,0.12)] sm:p-8"
            >
              <h3 className="text-xl font-semibold text-[#0A0A0A]">
                Apply calibrated settings?
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#6B6B66]">
                Your current settings will be backed up encrypted first so you can revert with one click. WiFi may pause for about 5 seconds while the radio applies.
              </p>

              <div className="mt-5 space-y-2.5 rounded-2xl border border-[#ECECE8] bg-[#F8F8F6] p-4">
                {pendingItems.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-[#0A0A0A]">{item.title}</span>
                    <span className="text-[#6B6B66]">{item.targetLabel}</span>
                  </div>
                ))}
              </div>

              <div className="mt-7 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setConfirmApplyOpen(false)}
                  className="rounded-full bg-[#F8F8F6] px-5 py-2.5 text-sm font-semibold text-[#0A0A0A] hover:bg-[#ECECE8]"
                >
                  Cancel
                </button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={applying}
                  onClick={() => void handleConfirmApply()}
                  className="rounded-full bg-[#FFCC00] px-6 py-2.5 text-sm font-semibold text-[#0A0A0A] hover:bg-[#F2C200] disabled:opacity-50"
                >
                  {applying ? "Calibrating..." : "Apply settings"}
                </motion.button>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Custom confirmation modal before reverting */}
      <ConfirmModal
        open={confirmRevertOpen}
        title="Revert to previous router settings?"
        description={
          state?.snapshotAppliedAt
            ? `This restores both routers back to your encrypted backup saved on ${formatHumanDateTime(state.snapshotAppliedAt)}. WiFi may briefly pause for a few seconds.`
            : "This restores both routers back to your saved pre calibration backup. WiFi may briefly pause for a few seconds."
        }
        confirmLabel="Revert settings"
        destructive
        busy={reverting}
        onCancel={() => setConfirmRevertOpen(false)}
        onConfirm={handleConfirmRevert}
      />
    </>
  );
}

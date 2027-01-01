// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Edit02Icon, RefreshIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { api, type PlanConfig } from "../lib/api";
import { daysBetween, daysUntil, formatHumanDate } from "../lib/format";
import { CustomDropdown, type DropdownOption } from "./ui/CustomDropdown";
import { CustomInput } from "./ui/CustomInput";
import { CustomSwitch } from "./ui/CustomSwitch";

const DURATION_OPTIONS: DropdownOption<string>[] = [
  { value: "30", label: "30 days", description: "Standard monthly broadband plan" },
  { value: "14", label: "14 days", description: "Two week bundle" },
  { value: "7", label: "7 days", description: "Weekly bundle" },
  { value: "90", label: "90 days", description: "Quarterly broadband plan" },
  { value: "custom", label: "Custom expiry date", description: "Pick an exact date" },
];

function addDaysIso(startIso: string, days: number): string {
  const d = new Date(`${startIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return startIso;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

interface PlanCardProps {
  plan: PlanConfig;
  onUpdated: (next: PlanConfig) => void;
}

export function PlanCard({ plan, onUpdated }: PlanCardProps) {
  const [editing, setEditing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [feedback, setFeedback] = useState("");

  const [planName, setPlanName] = useState(plan.planName);
  const [phoneNumber, setPhoneNumber] = useState(plan.phoneNumber);
  const [isUnlimited, setIsUnlimited] = useState(plan.isUnlimited);
  const [quotaGb, setQuotaGb] = useState(plan.quotaGb ? String(plan.quotaGb) : "");
  const [purchaseDate, setPurchaseDate] = useState(plan.purchaseDate);
  const [expiryDate, setExpiryDate] = useState(plan.expiryDate);
  const [durationPreset, setDurationPreset] = useState("30");

  const remaining = daysUntil(plan.expiryDate);
  const isExpired = remaining <= 0;
  const totalDays = daysBetween(plan.purchaseDate, plan.expiryDate);
  const elapsed = isExpired ? totalDays : Math.min(totalDays, Math.max(0, totalDays - remaining));
  const progressPct = isExpired
    ? 100
    : Math.min(100, Math.max(4, Math.round((elapsed / totalDays) * 100)));

  function openEditor() {
    setPlanName(plan.planName);
    setPhoneNumber(plan.phoneNumber);
    setIsUnlimited(plan.isUnlimited);
    setQuotaGb(plan.quotaGb ? String(plan.quotaGb) : "");
    setPurchaseDate(plan.purchaseDate);
    setExpiryDate(plan.expiryDate);
    setDurationPreset("custom");
    setFeedback("");
    setEditing(true);
  }

  async function handleSyncSms() {
    setSyncing(true);
    setFeedback("");
    try {
      const res = await api.syncPlanFromSms();
      onUpdated(res.plan);
      setFeedback(
        res.renewed
          ? "Plan renewed and cycle dates updated from MTN SMS"
          : res.foundExpiry
            ? "Checked MTN messages. Plan dates are already up to date"
            : "Checked MTN messages. No renewal confirmation SMS found yet"
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Could not read messages right now");
    } finally {
      setSyncing(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback("");
    try {
      const updated = await api.updatePlan({
        planName: planName.trim() || "MTN Home Broadband",
        phoneNumber: phoneNumber.trim(),
        isUnlimited,
        quotaGb: isUnlimited ? null : Number(quotaGb) || null,
        purchaseDate,
        expiryDate,
        source: "manual",
        notes: "",
      });
      onUpdated(updated);
      setEditing(false);
      setFeedback("Plan dates saved");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Could not save plan");
    } finally {
      setSaving(false);
    }
  }

  function handleCopyPhone() {
    navigator.clipboard.writeText(plan.phoneNumber).then(() => {
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1800);
    });
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.1 }}
      className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6 sm:p-8"
    >
      <div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#6B6B66]">Your plan</p>
            <h2 className="mt-2 text-xl font-semibold text-[#0A0A0A]">{plan.planName}</h2>
          </div>

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={handleSyncSms}
              disabled={syncing}
              title="Sync from messages"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#0A0A0A] transition-colors hover:border-[#0A0A0A] disabled:opacity-50"
            >
              <motion.span
                animate={syncing ? { rotate: 360 } : { rotate: 0 }}
                transition={syncing ? { repeat: Infinity, duration: 0.9, ease: "linear" } : {}}
                className="inline-flex"
              >
                <HugeiconsIcon icon={RefreshIcon} size={15} strokeWidth={1.8} />
              </motion.span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => (editing ? setEditing(false) : openEditor())}
              title="Edit plan dates"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#0A0A0A] transition-colors hover:border-[#0A0A0A]"
            >
              <HugeiconsIcon icon={Edit02Icon} size={15} strokeWidth={1.8} />
            </motion.button>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {!editing ? (
            <motion.div
              key="view"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="mt-7 space-y-6"
            >
              <div className="flex items-baseline justify-between gap-4">
                {isExpired ? (
                  <div>
                    <span className="text-2xl font-semibold tracking-[-0.03em] text-[#DC2626]">
                      Plan expired
                    </span>
                    <p className="mt-1 text-xs text-[#6B6B66]">
                      No renewal SMS detected since {formatHumanDate(plan.expiryDate)}
                    </p>
                  </div>
                ) : (
                  <div>
                    <span className="metric-display text-4xl text-[#0A0A0A]">{remaining}</span>
                    <span className="ml-2 text-sm text-[#6B6B66]">
                      {remaining === 1 ? "day left" : "days left"}
                    </span>
                  </div>
                )}
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    isExpired
                      ? "bg-[#FEF2F2] text-[#DC2626]"
                      : "bg-[#FFF9DB] text-[#0A0A0A]"
                  }`}
                >
                  {isExpired
                    ? "Renewal needed"
                    : plan.isUnlimited
                      ? "Unlimited"
                      : `${plan.quotaGb ?? 0} GB`}
                </span>
              </div>

              {/* Animated progress bar */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ECECE8]">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ type: "spring", stiffness: 200, damping: 28 }}
                  className={`h-full rounded-full ${
                    isExpired || remaining <= 3 ? "bg-[#DC2626]" : "bg-[#FFCC00]"
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-6 pt-1">
                <div>
                  <p className="text-xs text-[#6B6B66]">Started</p>
                  <p className="mt-1 text-sm font-semibold text-[#0A0A0A]">
                    {formatHumanDate(plan.purchaseDate)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B6B66]">
                    {isExpired ? "Expired on" : "Renews on"}
                  </p>
                  <p
                    className={`mt-1 text-sm font-semibold ${
                      isExpired ? "text-[#DC2626]" : "text-[#0A0A0A]"
                    }`}
                  >
                    {formatHumanDate(plan.expiryDate)}
                  </p>
                </div>
              </div>

              {isExpired ? (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={handleSyncSms}
                  disabled={syncing}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#FFCC00] px-4 py-2.5 text-xs font-semibold text-[#0A0A0A] transition-colors hover:bg-[#F2C200] disabled:opacity-60"
                >
                  <HugeiconsIcon icon={RefreshIcon} size={14} strokeWidth={1.9} />
                  {syncing ? "Checking MTN SMS..." : "I already renewed, check SMS"}
                </motion.button>
              ) : null}

              <div className="flex items-center justify-between rounded-2xl border border-[#ECECE8] bg-white px-4 py-3">
                <div>
                  <p className="text-xs text-[#6B6B66]">Router SIM number</p>
                  <p className="mt-0.5 text-sm font-semibold text-[#0A0A0A] tabular-num">
                    {plan.phoneNumber}
                  </p>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={handleCopyPhone}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#0A0A0A] transition-colors hover:bg-[#FFCC00]"
                >
                  <HugeiconsIcon
                    icon={copiedPhone ? Tick02Icon : Copy01Icon}
                    size={14}
                    strokeWidth={1.9}
                  />
                  {copiedPhone ? "Copied" : "Copy"}
                </motion.button>
              </div>
            </motion.div>
          ) : (
            <motion.form
              key="edit"
              onSubmit={handleSave}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="mt-6 space-y-4"
            >
              <CustomInput
                label="Plan name"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                placeholder="MTN Home Broadband"
              />
              <CustomInput
                label="Router SIM number"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="Enter router SIM number"
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <CustomInput
                  type="date"
                  label="Purchase date"
                  value={purchaseDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setPurchaseDate(nextStart);
                    if (durationPreset !== "custom") {
                      setExpiryDate(addDaysIso(nextStart, Number(durationPreset)));
                    }
                  }}
                />
                <CustomDropdown
                  label="Plan length"
                  value={durationPreset}
                  options={DURATION_OPTIONS}
                  onChange={(val) => {
                    setDurationPreset(val);
                    if (val !== "custom") {
                      setExpiryDate(addDaysIso(purchaseDate, Number(val)));
                    }
                  }}
                />
              </div>

              {durationPreset === "custom" ? (
                <CustomInput
                  type="date"
                  label="Expiry date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              ) : null}

              <div className="rounded-2xl border border-[#ECECE8] bg-white px-4 py-3">
                <CustomSwitch
                  checked={isUnlimited}
                  onChange={setIsUnlimited}
                  label="Unlimited data plan"
                  description="Switch off if your plan has a fixed GB cap"
                />
              </div>

              {!isUnlimited ? (
                <CustomInput
                  type="number"
                  label="Data cap in GB"
                  value={quotaGb}
                  onChange={(e) => setQuotaGb(e.target.value)}
                  placeholder="200"
                />
              ) : null}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#6B6B66] hover:text-[#0A0A0A]"
                >
                  Cancel
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.97 }}
                  disabled={saving}
                  className="rounded-full bg-[#FFCC00] px-5 py-2 text-sm font-semibold text-[#0A0A0A] hover:bg-[#F2C200] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save plan"}
                </motion.button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      {feedback ? (
        <p className="mt-5 text-xs font-medium text-[#6B6B66]">{feedback}</p>
      ) : !editing && !isExpired && plan.source === "sms" ? (
        <p className="mt-5 text-xs text-[#6B6B66]">
          Renewal confirmed from your MTN SMS inbox.
        </p>
      ) : plan.source === "estimated" && !editing ? (
        <p className="mt-5 text-xs text-[#6B6B66]">
          Estimated dates. Sync from MTN messages or edit anytime.
        </p>
      ) : null}
    </motion.section>
  );
}

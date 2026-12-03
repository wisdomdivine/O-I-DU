// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Copy01Icon,
  Delete02Icon,
  PlusSignIcon,
  RefreshIcon,
  SentIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { api, type SmsItem, type SmsResponse } from "../lib/api";
import { formatHumanDateTime } from "../lib/format";
import { ConfirmModal } from "./ui/ConfirmModal";
import { CustomDropdown, type DropdownOption } from "./ui/CustomDropdown";
import { CustomInput } from "./ui/CustomInput";

interface SmsPanelProps {
  onOpenVault: () => void;
}

export function SmsPanel({ onOpenVault }: SmsPanelProps) {
  const [data, setData] = useState<SmsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [senderFilter, setSenderFilter] = useState("all");
  const [copiedOtp, setCopiedOtp] = useState(false);

  const [composing, setComposing] = useState(false);
  const [toNumber, setToNumber] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");

  const [pendingDelete, setPendingDelete] = useState<SmsItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSms();
      setData(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not load messages");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSms();
  }, [loadSms]);

  const senderOptions: DropdownOption<string>[] = useMemo(() => {
    const uniq = Array.from(new Set((data?.messages ?? []).map((m) => m.sender).filter(Boolean)));
    return [
      { value: "all", label: "All senders" },
      ...uniq.map((s) => ({ value: s, label: s })),
    ];
  }, [data]);

  const visibleMessages = useMemo(() => {
    const list = data?.messages ?? [];
    if (senderFilter === "all") return list;
    return list.filter((m) => m.sender === senderFilter);
  }, [data, senderFilter]);

  function handleCopyOtp(code: string) {
    navigator.clipboard.writeText(code).then(() => {
      setCopiedOtp(true);
      setTimeout(() => setCopiedOtp(false), 1800);
    });
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!toNumber.trim() || !body.trim()) return;
    setSending(true);
    setNotice("");
    try {
      await api.sendSms(toNumber.trim(), body.trim());
      setToNumber("");
      setBody("");
      setComposing(false);
      setNotice("Message sent");
      setTimeout(() => {
        void loadSms();
      }, 2500);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Message could not be sent");
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteSms(pendingDelete.id);
      setPendingDelete(null);
      await loadSms();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not delete message");
    } finally {
      setDeleting(false);
    }
  }

  async function handleMarkAllRead() {
    const unreadIds = (data?.messages ?? []).filter((m) => m.isUnread).map((m) => m.id);
    if (!unreadIds.length) return;
    try {
      await api.markSmsRead(unreadIds);
      await loadSms();
    } catch {
      // Ignore
    }
  }

  if (data?.needsAuth) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-12 text-center"
      >
        <h2 className="text-2xl font-semibold text-[#0A0A0A]">Save your outdoor password first</h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-[#6B6B66]">
          Add your outdoor unit password to the encrypted vault once so O-I-DU can fetch your MTN messages and login codes automatically.
        </p>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onOpenVault}
          className="mt-7 rounded-full bg-[#FFCC00] px-6 py-3 text-sm font-semibold text-[#0A0A0A] hover:bg-[#F2C200]"
        >
          Open vault settings
        </motion.button>
      </motion.div>
    );
  }

  const unreadCount = (data?.messages ?? []).filter((m) => m.isUnread).length;

  return (
    <div className="space-y-8">
      {/* Pinned latest OTP banner */}
      <AnimatePresence>
        {data?.latestOtp ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: "spring", stiffness: 340, damping: 28 }}
            className="flex flex-wrap items-center justify-between gap-6 rounded-3xl bg-[#FFCC00] px-8 py-7 text-[#0A0A0A]"
          >
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#0A0A0A]/70">
                Latest verification code from {data.latestOtp.sender}
              </p>
              <div className="flex flex-wrap items-baseline gap-4">
                <span className="metric-display text-4xl tracking-tight">
                  {data.latestOtp.code}
                </span>
                <span className="text-xs font-medium text-[#0A0A0A]/70">
                  {formatHumanDateTime(data.latestOtp.receivedAt)}
                </span>
              </div>
              <p className="max-w-xl text-xs text-[#0A0A0A]/75">{data.latestOtp.preview}</p>
            </div>

            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => handleCopyOtp(data.latestOtp!.code)}
              className="inline-flex items-center gap-2 rounded-full bg-[#0A0A0A] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#222220]"
            >
              <HugeiconsIcon
                icon={copiedOtp ? Tick02Icon : Copy01Icon}
                size={16}
                strokeWidth={1.9}
              />
              {copiedOtp ? "Code copied" : "Copy code"}
            </motion.button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-[#0A0A0A]">Text messages</h2>
          <p className="mt-1 text-sm text-[#6B6B66]">
            {visibleMessages.length} messages on your router SIM
            {data?.fromCache ? " shown from encrypted cache" : ""}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
            <CustomDropdown
              compact
              align="left"
              value={senderFilter}
              options={senderOptions}
              onChange={setSenderFilter}
            />
          </div>

          {unreadCount > 0 ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={handleMarkAllRead}
              className="rounded-full border border-[#E5E5E0] bg-white px-4 py-2 text-sm font-semibold text-[#0A0A0A] hover:border-[#0A0A0A]"
            >
              Mark all read
            </motion.button>
          ) : null}

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => void loadSms()}
            disabled={loading}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#0A0A0A] hover:border-[#0A0A0A]"
            title="Refresh messages"
          >
            <motion.span
              animate={loading ? { rotate: 360 } : { rotate: 0 }}
              transition={loading ? { repeat: Infinity, duration: 0.85, ease: "linear" } : {}}
              className="inline-flex"
            >
              <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.8} />
            </motion.span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setComposing((v) => !v)}
            className="inline-flex items-center gap-2 rounded-full bg-[#0A0A0A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#222220]"
          >
            <HugeiconsIcon icon={PlusSignIcon} size={15} strokeWidth={2} />
            New message
          </motion.button>
        </div>
      </div>

      {/* Compose drawer */}
      <AnimatePresence>
        {composing ? (
          <motion.form
            onSubmit={handleSend}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="space-y-5 rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h3 className="text-base font-semibold text-[#0A0A0A]">Send a text message</h3>
                <button
                  type="button"
                  onClick={() => {
                    setToNumber("312");
                    setBody("2");
                  }}
                  className="rounded-full bg-[#FFF9DB] px-3.5 py-1.5 text-xs font-semibold text-[#0A0A0A] hover:bg-[#FFCC00]"
                >
                  Fill MTN balance text (2 to 312)
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <CustomInput
                  label="Recipient"
                  placeholder="312 or phone number"
                  value={toNumber}
                  onChange={(e) => setToNumber(e.target.value)}
                />
                <div className="sm:col-span-2">
                  <CustomInput
                    label="Message"
                    placeholder="Write your message"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setComposing(false)}
                  className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#6B6B66] hover:text-[#0A0A0A]"
                >
                  Cancel
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.97 }}
                  disabled={sending || !toNumber.trim() || !body.trim()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#FFCC00] px-6 py-2.5 text-sm font-semibold text-[#0A0A0A] hover:bg-[#F2C200] disabled:opacity-50"
                >
                  <HugeiconsIcon icon={SentIcon} size={15} strokeWidth={1.9} />
                  {sending ? "Sending..." : "Send message"}
                </motion.button>
              </div>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>

      {notice ? <p className="text-sm font-medium text-[#6B6B66]">{notice}</p> : null}

      {/* Message list */}
      <div className="space-y-3">
        {loading && !data ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-24 animate-pulse rounded-3xl border border-[#ECECE8] bg-[#F8F8F6]"
              />
            ))}
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-12 text-center text-sm text-[#6B6B66]">
            No text messages found on your outdoor unit.
          </div>
        ) : (
          visibleMessages.map((msg, idx) => (
            <motion.article
              key={msg.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.025, 0.25) }}
              className={`group rounded-3xl border p-6 transition-colors ${
                msg.isUnread
                  ? "border-[#F2D556] bg-[#FFFDF2]"
                  : "border-[#ECECE8] bg-white hover:bg-[#FBFBFA]"
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm font-semibold text-[#0A0A0A]">{msg.sender}</span>
                  {msg.isUnread ? (
                    <span className="rounded-full bg-[#FFCC00] px-2.5 py-0.5 text-[11px] font-semibold text-[#0A0A0A]">
                      New
                    </span>
                  ) : null}
                  {msg.direction === "outgoing" ? (
                    <span className="rounded-full bg-[#ECECE8] px-2.5 py-0.5 text-[11px] font-medium text-[#6B6B66]">
                      Sent
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs text-[#6B6B66]">
                    {formatHumanDateTime(msg.receivedAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(msg)}
                    title="Delete message"
                    aria-label="Delete message"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#9C9C95] opacity-100 transition-all hover:bg-[#FEE2E2] hover:text-[#DC2626] sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <HugeiconsIcon icon={Delete02Icon} size={15} strokeWidth={1.8} />
                  </button>
                </div>
              </div>

              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[#2A2A27]">
                {msg.body}
              </p>
            </motion.article>
          ))
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Delete this message?"
        description="This removes the message permanently from your outdoor unit SIM inbox."
        confirmLabel="Delete message"
        destructive
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}

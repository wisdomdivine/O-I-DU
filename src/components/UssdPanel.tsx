// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { SentIcon } from "@hugeicons/core-free-icons";
import { api, type UssdHistoryEntry } from "../lib/api";
import { formatHumanDateTime } from "../lib/format";
import { CustomInput } from "./ui/CustomInput";

const QUICK_CODES = [
  { label: "Check data balance", code: "*323#", hint: "Standard MTN data check" },
  { label: "Broadband balance", code: "*461*4#", hint: "MTN router bundle check" },
  { label: "Check airtime", code: "*310#", hint: "Main account airtime" },
  { label: "Check my number", code: "*123*1*1#", hint: "Confirm router SIM number" },
];

interface UssdPanelProps {
  onOpenVault: () => void;
}

export function UssdPanel({ onOpenVault }: UssdPanelProps) {
  const [history, setHistory] = useState<UssdHistoryEntry[]>([]);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [customCode, setCustomCode] = useState("");
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .getUssdHistory()
      .then((res) => {
        setHistory(res.history);
        setNeedsAuth(res.needsAuth);
      })
      .catch(() => {});
  }, []);

  async function runCode(code: string) {
    const clean = code.trim();
    if (!clean || activeCode) return;
    setActiveCode(clean);
    setError("");
    try {
      const res = await api.sendUssd(clean);
      setHistory((prev) => [res.entry, ...prev]);
      setCustomCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network request failed");
    } finally {
      setActiveCode(null);
    }
  }

  function handleCustomSubmit(e: FormEvent) {
    e.preventDefault();
    void runCode(customCode);
  }

  if (needsAuth) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-12 text-center"
      >
        <h2 className="text-2xl font-semibold text-[#0A0A0A]">Save your outdoor password first</h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-[#6B6B66]">
          Once your outdoor unit password is stored in the encrypted vault, you can run MTN balance checks right here with one click.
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

  return (
    <div className="space-y-10">
      {/* Quick shortcuts */}
      <section className="space-y-5">
        <div>
          <h2 className="text-2xl font-semibold text-[#0A0A0A]">Balance checks</h2>
          <p className="mt-1 text-sm text-[#6B6B66]">
            Send quick MTN USSD codes through your outdoor SIM. Every reply is saved encrypted below.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_CODES.map((item) => {
            const busy = activeCode === item.code;
            return (
              <motion.button
                key={item.code}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                disabled={Boolean(activeCode)}
                onClick={() => void runCode(item.code)}
                className="flex flex-col items-start justify-between rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6 text-left transition-colors hover:border-[#0A0A0A] hover:bg-white disabled:opacity-60"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0A0A0A]">{item.label}</p>
                  <p className="mt-1 text-xs text-[#6B6B66]">{item.hint}</p>
                </div>
                <span className="mt-5 rounded-full bg-[#FFF9DB] px-3 py-1 text-xs font-semibold text-[#0A0A0A] tabular-num">
                  {busy ? "Checking..." : item.code}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Manual USSD box */}
      <form
        onSubmit={handleCustomSubmit}
        className="flex flex-col gap-4 rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-7 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <CustomInput
            label="Dial a custom code"
            placeholder="*312*500#"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value)}
            error={error}
          />
        </div>
        <motion.button
          type="submit"
          whileTap={{ scale: 0.97 }}
          disabled={Boolean(activeCode) || !customCode.trim()}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#FFCC00] px-7 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#F2C200] disabled:opacity-50"
        >
          <HugeiconsIcon icon={SentIcon} size={15} strokeWidth={1.9} />
          {activeCode ? "Waiting for MTN..." : "Run code"}
        </motion.button>
      </form>

      {/* Saved encrypted reply history */}
      <section className="space-y-4">
        <h3 className="text-base font-semibold text-[#0A0A0A]">Saved replies</h3>

        {history.length === 0 ? (
          <div className="rounded-3xl border border-[#ECECE8] bg-white p-10 text-center text-sm text-[#6B6B66]">
            Run any balance check above and its reply will stay saved here.
          </div>
        ) : (
          <div className="space-y-3">
            {history.map((entry, idx) => (
              <motion.div
                key={entry.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.2) }}
                className="rounded-3xl border border-[#ECECE8] bg-white p-6"
              >
                <div className="flex items-center justify-between gap-4">
                  <span className="rounded-full bg-[#F8F8F6] px-3 py-1 text-xs font-semibold text-[#0A0A0A] tabular-num">
                    {entry.code}
                  </span>
                  <span className="text-xs text-[#6B6B66]">
                    {formatHumanDateTime(entry.createdAt)}
                  </span>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[#2A2A27]">
                  {entry.response}
                </p>
              </motion.div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

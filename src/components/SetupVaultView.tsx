// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { Shield01Icon } from "@hugeicons/core-free-icons";
import { api, type AuthStatus } from "../lib/api";
import { CustomInput } from "./ui/CustomInput";
import { CustomSwitch } from "./ui/CustomSwitch";
import { MtnLogo } from "./ui/MtnLogo";

interface SetupVaultViewProps {
  authStatus: AuthStatus;
  onComplete: () => void;
}

export function SetupVaultView({
  authStatus,
  onComplete,
}: SetupVaultViewProps) {
  const [iduHost, setIduHost] = useState(authStatus.hosts.iduHost);
  const [oduHost, setOduHost] = useState(authStatus.hosts.oduHost);
  const [iduPassword, setIduPassword] = useState("");
  const [oduPassword, setOduPassword] = useState("");
  const [showHosts, setShowHosts] = useState(false);

  const [enableLock, setEnableLock] = useState(false);
  const [passcode, setPasscode] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!authStatus.hasOduPassword && !oduPassword.trim()) {
      setError("Enter your outdoor unit password to continue");
      return;
    }
    if (!authStatus.hasIduPassword && !iduPassword.trim()) {
      setError("Enter your indoor WiFi router password to continue");
      return;
    }
    if (enableLock && passcode.trim().length < 4) {
      setError("Choose a dashboard passcode with at least 4 characters");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await api.saveCredentials({
        iduHost,
        oduHost,
        iduPassword: iduPassword.trim() || undefined,
        oduPassword: oduPassword.trim() || undefined,
      });

      if (enableLock && passcode.trim()) {
        await api.saveAppLock({
          enabled: true,
          passcode: passcode.trim(),
        });
      }

      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify router credentials");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-4 py-12 sm:px-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 330, damping: 28 }}
        className="w-full max-w-xl rounded-3xl border border-[#ECECE8] bg-white p-6 shadow-[0_24px_80px_rgba(0,0,0,0.05)] sm:p-11"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <MtnLogo size="md" />
            <span className="text-base font-semibold tracking-[-0.04em] text-[#0A0A0A]">
              O-I-DU
            </span>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF9DB] px-3.5 py-1.5 text-xs font-semibold text-[#0A0A0A]">
            <HugeiconsIcon icon={Shield01Icon} size={14} strokeWidth={1.9} />
            {authStatus.keyStorage === "keychain"
              ? "AES 256 GCM Keychain"
              : authStatus.keyStorage === "dpapi"
                ? "AES 256 GCM Windows DPAPI"
                : "AES 256 GCM Encrypted"}
          </span>
        </div>

        <h1 className="mt-8 text-3xl font-semibold text-[#0A0A0A]">
          Sign in once to both routers
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#6B6B66]">
          Enter your indoor WiFi router and outdoor antenna passwords below. Both passwords are verified locally and encrypted on your Mac so you never have to keep logging back in.
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <CustomInput
            type="password"
            allowReveal
            label={`Outdoor antenna password (${oduHost})`}
            placeholder={
              authStatus.hasOduPassword
                ? "Already saved in vault"
                : "Enter your G5FA password"
            }
            hint="Unlocks live download and upload speeds, monthly data, messages, and balance checks"
            value={oduPassword}
            onChange={(e) => setOduPassword(e.target.value)}
            autoFocus
          />

          <CustomInput
            type="password"
            allowReveal
            label={`Indoor WiFi router password (${iduHost})`}
            placeholder={
              authStatus.hasIduPassword
                ? "Already saved in vault"
                : "Enter your MF296A password"
            }
            hint="Unlocks connected devices, custom nicknames, and guest WiFi QR codes"
            value={iduPassword}
            onChange={(e) => setIduPassword(e.target.value)}
          />

          {/* Optional dashboard passcode */}
          <div className="rounded-2xl border border-[#ECECE8] bg-[#F8F8F6] px-5 py-4">
            <CustomSwitch
              checked={enableLock}
              onChange={setEnableLock}
              label="Add a dashboard passcode"
              description="Optional extra lock before anyone on this computer can view messages or controls"
            />

            <AnimatePresence>
              {enableLock ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="pt-4">
                    <CustomInput
                      type="password"
                      allowReveal
                      placeholder="Choose at least 4 characters"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                    />
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          {/* Optional router IP toggle */}
          <div>
            <button
              type="button"
              onClick={() => setShowHosts((v) => !v)}
              className="text-xs font-semibold text-[#6B6B66] transition-colors hover:text-[#0A0A0A]"
            >
              {showHosts ? "Hide router addresses" : "Change router IP addresses"}
            </button>

            <AnimatePresence>
              {showHosts ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <CustomInput
                      label="Outdoor antenna IP"
                      value={oduHost}
                      onChange={(e) => setOduHost(e.target.value)}
                    />
                    <CustomInput
                      label="Indoor WiFi IP"
                      value={iduHost}
                      onChange={(e) => setIduHost(e.target.value)}
                    />
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          {error ? (
            <p className="rounded-2xl bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#991B1B]">
              {error}
            </p>
          ) : null}

          <div className="pt-2">
            <motion.button
              type="submit"
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              disabled={busy}
              className="w-full rounded-full bg-[#FFCC00] px-7 py-3.5 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#F2C200] disabled:opacity-50"
            >
              {busy ? "Verifying and encrypting..." : "Verify and enter dashboard"}
            </motion.button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

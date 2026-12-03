// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowUpRight01Icon,
  Copy01Icon,
  EyeIcon,
  Shield01Icon,
  Tick02Icon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import { api, type AuthStatus, type LanStatus, type WifiResponse } from "../lib/api";
import { ConfirmModal } from "./ui/ConfirmModal";
import { CustomInput } from "./ui/CustomInput";
import { CustomSwitch } from "./ui/CustomSwitch";

interface SettingsPanelProps {
  authStatus: AuthStatus;
  onVaultChanged: () => void;
}

export function SettingsPanel({ authStatus, onVaultChanged }: SettingsPanelProps) {
  // Vault credentials state
  const [iduHost, setIduHost] = useState(authStatus.hosts.iduHost);
  const [oduHost, setOduHost] = useState(authStatus.hosts.oduHost);
  const [iduPassword, setIduPassword] = useState("");
  const [oduPassword, setOduPassword] = useState("");
  const [savingVault, setSavingVault] = useState(false);
  const [vaultMessage, setVaultMessage] = useState("");
  const [vaultError, setVaultError] = useState("");

  // App lock state
  const [lockEnabled, setLockEnabled] = useState(authStatus.lockEnabled);
  const [currentPasscode, setCurrentPasscode] = useState("");
  const [newPasscode, setNewPasscode] = useState("");
  const [savingLock, setSavingLock] = useState(false);
  const [lockMessage, setLockMessage] = useState("");
  const [lockError, setLockError] = useState("");

  // WiFi guest cards state
  const [wifiRes, setWifiRes] = useState<WifiResponse | null>(null);
  const [show2gPass, setShow2gPass] = useState(false);
  const [show5gPass, setShow5gPass] = useState(false);
  const [copiedBand, setCopiedBand] = useState<"" | "2g" | "5g">("");

  // Phone access on WiFi (LAN) state
  const [lanStatus, setLanStatus] = useState<LanStatus | null>(null);
  const [togglingLan, setTogglingLan] = useState(false);
  const [lanError, setLanError] = useState("");
  const [copiedLanUrl, setCopiedLanUrl] = useState(false);

  // Reboot modal
  const [rebootTarget, setRebootTarget] = useState<null | "idu" | "odu">(null);
  const [rebooting, setRebooting] = useState(false);
  const [rebootMessage, setRebootMessage] = useState("");

  useEffect(() => {
    setLockEnabled(authStatus.lockEnabled);
    setIduHost(authStatus.hosts.iduHost);
    setOduHost(authStatus.hosts.oduHost);
  }, [authStatus]);

  useEffect(() => {
    api
      .getWifi()
      .then(setWifiRes)
      .catch(() => {});
  }, [authStatus.hasIduPassword]);

  useEffect(() => {
    api
      .getLan()
      .then(setLanStatus)
      .catch(() => {});
  }, [authStatus.lockEnabled]);

  async function handleToggleLan(next: boolean) {
    setTogglingLan(true);
    setLanError("");
    try {
      const updated = await api.setLan(next);
      setLanStatus(updated);
    } catch (err) {
      setLanError(err instanceof Error ? err.message : "Could not update phone access");
    } finally {
      setTogglingLan(false);
    }
  }

  function copyLanUrl(url: string) {
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLanUrl(true);
      setTimeout(() => setCopiedLanUrl(false), 1800);
    });
  }

  async function handleSaveVault(e: FormEvent) {
    e.preventDefault();
    setSavingVault(true);
    setVaultError("");
    setVaultMessage("");
    try {
      await api.saveCredentials({
        iduHost,
        oduHost,
        iduPassword: iduPassword || undefined,
        oduPassword: oduPassword || undefined,
      });
      setIduPassword("");
      setOduPassword("");
      setVaultMessage("Credentials verified and encrypted in your local vault");
      onVaultChanged();
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : "Could not save credentials");
    } finally {
      setSavingVault(false);
    }
  }

  async function handleSaveAppLock(e: FormEvent) {
    e.preventDefault();
    setSavingLock(true);
    setLockError("");
    setLockMessage("");
    try {
      await api.saveAppLock({
        enabled: lockEnabled,
        passcode: lockEnabled ? newPasscode : undefined,
        currentPasscode: authStatus.lockEnabled ? currentPasscode : undefined,
      });
      setCurrentPasscode("");
      setNewPasscode("");
      setLockMessage(
        lockEnabled ? "Dashboard lock enabled" : "Dashboard lock turned off"
      );
      onVaultChanged();
    } catch (err) {
      setLockError(err instanceof Error ? err.message : "Could not update app lock");
    } finally {
      setSavingLock(false);
    }
  }

  async function handleConfirmReboot() {
    if (!rebootTarget) return;
    setRebooting(true);
    setRebootMessage("");
    try {
      await api.reboot(rebootTarget);
      setRebootMessage(
        rebootTarget === "odu"
          ? "Outdoor antenna is restarting. Internet will return in about a minute."
          : "Indoor WiFi router is restarting. WiFi will reconnect shortly."
      );
      setRebootTarget(null);
    } catch (err) {
      setRebootMessage(err instanceof Error ? err.message : "Restart request failed");
    } finally {
      setRebooting(false);
    }
  }

  function copyWifiPassword(band: "2g" | "5g", text: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedBand(band);
      setTimeout(() => setCopiedBand(""), 1800);
    });
  }

  return (
    <div className="space-y-12">
      {/* Encrypted Vault Credentials */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-8 sm:p-10"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-[#0A0A0A]">Encrypted vault</h2>
            <p className="mt-2 max-w-xl text-sm text-[#6B6B66]">
              Your router passwords are encrypted with AES 256 GCM and sealed using{" "}
              {authStatus.keyStorage === "keychain"
                ? "macOS Keychain"
                : authStatus.keyStorage === "dpapi"
                  ? "Windows DPAPI"
                  : "an owner only local keyfile"}.
              They never leave your computer or reach the browser.
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-[#FFF9DB] px-4 py-2 text-xs font-semibold text-[#0A0A0A]">
            <HugeiconsIcon icon={Shield01Icon} size={15} strokeWidth={1.9} />
            {authStatus.keyStorage === "keychain"
              ? "Keychain protected"
              : authStatus.keyStorage === "dpapi"
                ? "Windows DPAPI protected"
                : "Encrypted locally"}
          </span>
        </div>

        <form onSubmit={handleSaveVault} className="mt-8 space-y-6">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <CustomInput
              label="Indoor WiFi router IP"
              value={iduHost}
              onChange={(e) => setIduHost(e.target.value)}
              placeholder="192.168.0.1"
            />
            <CustomInput
              label="Outdoor antenna IP"
              value={oduHost}
              onChange={(e) => setOduHost(e.target.value)}
              placeholder="192.168.254.1"
            />
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <CustomInput
              type="password"
              allowReveal
              label="Indoor router password"
              placeholder={
                authStatus.hasIduPassword
                  ? "Saved in vault (enter new to replace)"
                  : "Enter MF296A admin password"
              }
              hint={authStatus.hasIduPassword ? "Currently encrypted and active" : "Used for devices and guest WiFi QR"}
              value={iduPassword}
              onChange={(e) => setIduPassword(e.target.value)}
            />
            <CustomInput
              type="password"
              allowReveal
              label="Outdoor unit password"
              placeholder={
                authStatus.hasOduPassword
                  ? "Saved in vault (enter new to replace)"
                  : "Enter G5FA admin password"
              }
              hint={authStatus.hasOduPassword ? "Currently encrypted and active" : "Used for speeds, messages, and USSD"}
              value={oduPassword}
              onChange={(e) => setOduPassword(e.target.value)}
            />
          </div>

          {vaultError ? <p className="text-sm font-medium text-[#DC2626]">{vaultError}</p> : null}
          {vaultMessage ? <p className="text-sm font-medium text-[#15803D]">{vaultMessage}</p> : null}

          <div className="flex justify-end">
            <motion.button
              type="submit"
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
              disabled={savingVault}
              className="rounded-full bg-[#FFCC00] px-7 py-3 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#F2C200] disabled:opacity-50"
            >
              {savingVault ? "Verifying and encrypting..." : "Verify and save"}
            </motion.button>
          </div>
        </form>
      </motion.section>

      {/* Guest WiFi QR cards */}
      {wifiRes?.wifi ? (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="space-y-5"
        >
          <div>
            <h2 className="text-2xl font-semibold text-[#0A0A0A]">Guest WiFi</h2>
            <p className="mt-1 text-sm text-[#6B6B66]">
              Let friends scan directly from their camera without typing your password.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            {[
              { key: "5g" as const, title: "5 GHz WiFi", info: wifiRes.wifi.band5g, shown: show5gPass, toggle: () => setShow5gPass((v) => !v) },
              { key: "2g" as const, title: "2.4 GHz WiFi", info: wifiRes.wifi.band2g, shown: show2gPass, toggle: () => setShow2gPass((v) => !v) },
            ].map((band) => (
              <div
                key={band.key}
                className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-white p-8"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#6B6B66]">{band.title}</p>
                    <h3 className="mt-1 text-lg font-semibold text-[#0A0A0A]">
                      {band.info.ssid || "Disabled"}
                    </h3>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      band.info.enabled
                        ? "bg-[#FFF9DB] text-[#0A0A0A]"
                        : "bg-[#F8F8F6] text-[#6B6B66]"
                    }`}
                  >
                    {band.info.enabled ? "Active" : "Off"}
                  </span>
                </div>

                {band.info.qrDataUrl ? (
                  <div className="my-6 flex justify-center rounded-2xl bg-[#F8F8F6] p-5">
                    <img
                      src={band.info.qrDataUrl}
                      alt={`${band.info.ssid} QR code`}
                      className="h-44 w-44 rounded-xl bg-white p-2"
                    />
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#ECECE8] bg-[#F8F8F6] px-4 py-3">
                  <span className="truncate text-sm font-medium text-[#0A0A0A]">
                    {band.shown ? band.info.password || "Open network" : "Password hidden"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={band.toggle}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B6B66] hover:bg-white hover:text-[#0A0A0A]"
                      title={band.shown ? "Hide password" : "Reveal password"}
                    >
                      <HugeiconsIcon
                        icon={band.shown ? ViewOffSlashIcon : EyeIcon}
                        size={16}
                        strokeWidth={1.8}
                      />
                    </button>
                    {band.info.password ? (
                      <button
                        type="button"
                        onClick={() => copyWifiPassword(band.key, band.info.password)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B6B66] hover:bg-white hover:text-[#0A0A0A]"
                        title="Copy WiFi password"
                      >
                        <HugeiconsIcon
                          icon={copiedBand === band.key ? Tick02Icon : Copy01Icon}
                          size={16}
                          strokeWidth={1.8}
                        />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </motion.section>
      ) : null}

      {/* Phone access on home WiFi */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.06 }}
        className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6 sm:p-10"
      >
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold text-[#0A0A0A]">Phone access on WiFi</h2>
            <p className="mt-2 text-sm text-[#6B6B66]">
              Open O-I-DU from your phone on the same home WiFi and add it to your home screen. Dashboard lock must be enabled first so other people on your WiFi cannot open it without your passcode.
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-[#ECECE8] bg-white px-5 py-4">
          <CustomSwitch
            checked={Boolean(lanStatus?.enabled)}
            disabled={togglingLan || !authStatus.lockEnabled}
            onChange={(next) => void handleToggleLan(next)}
            label="Allow phone access on home WiFi"
            description={
              authStatus.lockEnabled
                ? lanStatus?.ip
                  ? `Listens only on your local WiFi address ${lanStatus.ip}`
                  : "Enable to open from phones on your home WiFi"
                : "Turn on Dashboard lock below first to unlock this switch"
            }
          />
        </div>

        {lanError ? <p className="mt-4 text-sm font-medium text-[#DC2626]">{lanError}</p> : null}

        {lanStatus?.enabled && lanStatus.url ? (
          <div className="mt-6 flex flex-col items-center gap-6 rounded-2xl border border-[#ECECE8] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2 text-center sm:text-left">
              <p className="text-xs font-medium text-[#6B6B66]">Open on your phone</p>
              <p className="text-lg font-semibold text-[#0A0A0A] tabular-num">{lanStatus.url}</p>
              <p className="max-w-md text-xs text-[#6B6B66]">
                Scan the QR code with your phone camera while connected to your home WiFi, sign in with your dashboard passcode, then tap Add to Home Screen.
              </p>
              <div className="pt-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => copyLanUrl(lanStatus.url!)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#FFCC00] px-5 py-2.5 text-xs font-semibold text-[#0A0A0A] hover:bg-[#F2C200]"
                >
                  <HugeiconsIcon
                    icon={copiedLanUrl ? Tick02Icon : Copy01Icon}
                    size={14}
                    strokeWidth={1.9}
                  />
                  {copiedLanUrl ? "Link copied" : "Copy phone link"}
                </motion.button>
              </div>
            </div>

            {lanStatus.qrDataUrl ? (
              <div className="shrink-0 rounded-2xl bg-[#F8F8F6] p-3">
                <img
                  src={lanStatus.qrDataUrl}
                  alt="Phone access QR code"
                  className="h-36 w-36 rounded-xl bg-white p-2"
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </motion.section>

      {/* Optional Dashboard App Lock + Dual Reboot */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 }}
          className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-8"
        >
          <h3 className="text-xl font-semibold text-[#0A0A0A]">Dashboard lock</h3>
          <p className="mt-2 text-sm text-[#6B6B66]">
            Require a passcode before anyone using this computer can view messages, OTPs, or router controls.
          </p>

          <form onSubmit={handleSaveAppLock} className="mt-6 space-y-5">
            <div className="rounded-2xl border border-[#ECECE8] bg-white px-5 py-4">
              <CustomSwitch
                checked={lockEnabled}
                onChange={setLockEnabled}
                label="Require passcode"
                description="Protected with scrypt and signed HttpOnly sessions"
              />
            </div>

            {authStatus.lockEnabled ? (
              <CustomInput
                type="password"
                allowReveal
                label="Current passcode"
                placeholder="Enter current passcode"
                value={currentPasscode}
                onChange={(e) => setCurrentPasscode(e.target.value)}
              />
            ) : null}

            {lockEnabled ? (
              <CustomInput
                type="password"
                allowReveal
                label="New passcode"
                placeholder="Choose at least 4 characters"
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
              />
            ) : null}

            {lockError ? <p className="text-sm font-medium text-[#DC2626]">{lockError}</p> : null}
            {lockMessage ? <p className="text-sm font-medium text-[#15803D]">{lockMessage}</p> : null}

            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              disabled={savingLock}
              className="rounded-full bg-[#0A0A0A] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#222220] disabled:opacity-50"
            >
              {savingLock ? "Updating..." : "Update lock"}
            </motion.button>
          </form>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="flex flex-col justify-between rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-8"
        >
          <div>
            <h3 className="text-xl font-semibold text-[#0A0A0A]">Restart equipment</h3>
            <p className="mt-2 text-sm text-[#6B6B66]">
              Restart either box cleanly if speeds stall or you want a fresh MTN tower handshake.
            </p>

            <div className="mt-6 space-y-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={!authStatus.hasOduPassword}
                onClick={() => setRebootTarget("odu")}
                className="flex w-full items-center justify-between rounded-2xl border border-[#ECECE8] bg-white px-5 py-4 text-left transition-colors hover:border-[#0A0A0A] disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0A0A0A]">Restart outdoor antenna</p>
                  <p className="mt-0.5 text-xs text-[#6B6B66]">Refreshes 5G signal and MTN link</p>
                </div>
                <span className="rounded-full bg-[#F8F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#0A0A0A]">
                  Restart
                </span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={!authStatus.hasIduPassword}
                onClick={() => setRebootTarget("idu")}
                className="flex w-full items-center justify-between rounded-2xl border border-[#ECECE8] bg-white px-5 py-4 text-left transition-colors hover:border-[#0A0A0A] disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0A0A0A]">Restart indoor WiFi</p>
                  <p className="mt-0.5 text-xs text-[#6B6B66]">Refreshes local WiFi networks</p>
                </div>
                <span className="rounded-full bg-[#F8F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#0A0A0A]">
                  Restart
                </span>
              </motion.button>
            </div>

            {rebootMessage ? (
              <p className="mt-4 text-sm font-medium text-[#0A0A0A]">{rebootMessage}</p>
            ) : null}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-5 border-t border-[#ECECE8] pt-6 text-xs font-medium text-[#6B6B66]">
            <a
              href={`http://${authStatus.hosts.oduHost}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-[#0A0A0A]"
            >
              Open stock outdoor page
              <HugeiconsIcon icon={ArrowUpRight01Icon} size={13} strokeWidth={1.8} />
            </a>
            <a
              href={`http://${authStatus.hosts.iduHost}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-[#0A0A0A]"
            >
              Open stock indoor page
              <HugeiconsIcon icon={ArrowUpRight01Icon} size={13} strokeWidth={1.8} />
            </a>
          </div>
        </motion.section>
      </div>

      <ConfirmModal
        open={Boolean(rebootTarget)}
        title={
          rebootTarget === "odu" ? "Restart outdoor antenna?" : "Restart indoor WiFi router?"
        }
        description="Your internet connection will briefly drop for about one minute while the unit reboots."
        confirmLabel="Restart now"
        destructive
        busy={rebooting}
        onCancel={() => setRebootTarget(null)}
        onConfirm={handleConfirmReboot}
      />
    </div>
  );
}

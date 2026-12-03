// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { Edit02Icon, RefreshIcon, UnavailableIcon } from "@hugeicons/core-free-icons";
import { api, type DeviceItem, type DevicesResponse } from "../lib/api";
import { formatBytes, formatSpeed } from "../lib/format";
import { ConfirmModal } from "./ui/ConfirmModal";
import { CustomDropdown, type DropdownOption } from "./ui/CustomDropdown";
import { CustomInput } from "./ui/CustomInput";

const BAND_FILTERS: DropdownOption<"all" | "wifi5g" | "wifi2g" | "wired">[] = [
  { value: "all", label: "All devices" },
  { value: "wifi5g", label: "5 GHz WiFi" },
  { value: "wifi2g", label: "2.4 GHz WiFi" },
  { value: "wired", label: "Wired cable" },
];

const SORT_OPTIONS: DropdownOption<"usage" | "speed" | "name">[] = [
  { value: "usage", label: "Most data used" },
  { value: "speed", label: "Fastest right now" },
  { value: "name", label: "Device name" },
];

const DEVICE_TYPES: DropdownOption<DeviceItem["deviceType"]>[] = [
  { value: "laptop", label: "Laptop" },
  { value: "phone", label: "Phone" },
  { value: "tablet", label: "Tablet" },
  { value: "tv", label: "TV" },
  { value: "console", label: "Console" },
  { value: "device", label: "Other device" },
];

interface DevicesPanelProps {
  onOpenVault: () => void;
}

function wifiSignalWord(rssi: number | null): string | null {
  if (rssi === null) return null;
  if (rssi >= -62) return "Strong WiFi";
  if (rssi >= -74) return "Good WiFi";
  if (rssi >= -84) return "Fair WiFi";
  return "Weak WiFi";
}

export function DevicesPanel({ onOpenVault }: DevicesPanelProps) {
  const [data, setData] = useState<DevicesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [bandFilter, setBandFilter] = useState<"all" | "wifi5g" | "wifi2g" | "wired">("all");
  const [sortBy, setSortBy] = useState<"usage" | "speed" | "name">("usage");
  const [editingMac, setEditingMac] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftType, setDraftType] = useState<DeviceItem["deviceType"]>("device");
  const [savingAlias, setSavingAlias] = useState(false);

  const [pendingBlock, setPendingBlock] = useState<{
    mac: string;
    label: string;
    hostname: string;
    block: boolean;
  } | null>(null);
  const [blocking, setBlocking] = useState(false);
  const [notice, setNotice] = useState("");

  const loadDevices = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api.getDevices();
      setData(res);
      setNotice("");
    } catch (err) {
      if (!quiet) {
        setNotice(err instanceof Error ? err.message : "Could not load connected devices");
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  // Real-time live polling every 3s while on Devices tab (pauses while renaming)
  useEffect(() => {
    if (editingMac) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadDevices(true);
      }
    }, 3000);
    return () => clearInterval(id);
  }, [editingMac, loadDevices]);

  const totalAcrossDevices = useMemo(() => {
    return (data?.devices ?? []).reduce((sum, d) => sum + (d.totalBytes || 0), 0);
  }, [data]);

  const liveTotalDownBps = useMemo(() => {
    return (data?.devices ?? []).reduce((sum, d) => sum + (d.downloadSpeedBps || 0), 0);
  }, [data]);

  const liveTotalUpBps = useMemo(() => {
    return (data?.devices ?? []).reduce((sum, d) => sum + (d.uploadSpeedBps || 0), 0);
  }, [data]);

  const filteredDevices = useMemo(() => {
    const list = [...(data?.devices ?? [])];
    const filtered =
      bandFilter === "all" ? list : list.filter((d) => d.connection === bandFilter);

    filtered.sort((a, b) => {
      if (sortBy === "speed") {
        return (
          b.downloadSpeedBps +
          b.uploadSpeedBps -
          (a.downloadSpeedBps + a.uploadSpeedBps)
        );
      }
      if (sortBy === "name") {
        const na = (a.nickname || a.hostname).toLowerCase();
        const nb = (b.nickname || b.hostname).toLowerCase();
        return na.localeCompare(nb);
      }
      return b.totalBytes - a.totalBytes;
    });
    return filtered;
  }, [data, bandFilter, sortBy]);

  function startEdit(device: DeviceItem) {
    setEditingMac(device.mac);
    setDraftName(device.nickname || (device.hostname === "Unnamed device" ? "" : device.hostname));
    setDraftType(device.deviceType || "device");
  }

  async function saveAlias(mac: string) {
    setSavingAlias(true);
    try {
      await api.saveDeviceAlias(mac, draftName, draftType);
      setEditingMac(null);
      await loadDevices(true);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not save nickname");
    } finally {
      setSavingAlias(false);
    }
  }

  async function confirmBlock() {
    if (!pendingBlock) return;
    setBlocking(true);
    try {
      await api.setDeviceBlocked(pendingBlock.mac, pendingBlock.hostname, pendingBlock.block);
      setPendingBlock(null);
      await loadDevices(true);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update WiFi access");
    } finally {
      setBlocking(false);
    }
  }

  if (data?.needsAuth) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-12 text-center"
      >
        <h2 className="text-2xl font-semibold text-[#0A0A0A]">Save your indoor router password first</h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-[#6B6B66]">
          Add your indoor WiFi router password to the encrypted vault to view connected devices, live usage per device, and WiFi controls.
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

  function connectionLabel(c: DeviceItem["connection"]): string {
    if (c === "wifi5g") return "5 GHz WiFi";
    if (c === "wifi2g") return "2.4 GHz WiFi";
    return "Wired";
  }

  const downNow = formatSpeed(liveTotalDownBps);
  const upNow = formatSpeed(liveTotalUpBps);
  const anyCapped = (data?.devices ?? []).some((d) => d.routerCounterCapped);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-[#0A0A0A]">Connected devices</h2>
          <p className="mt-1 text-sm text-[#6B6B66]">
            {data?.devices.length ?? 0} active on your indoor WiFi router, updating live
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
            <CustomDropdown
              compact
              align="left"
              value={sortBy}
              options={SORT_OPTIONS}
              onChange={setSortBy}
            />
          </div>
          <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
            <CustomDropdown
              compact
              align="right"
              value={bandFilter}
              options={BAND_FILTERS}
              onChange={setBandFilter}
            />
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => void loadDevices()}
            disabled={loading}
            title="Refresh devices"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#0A0A0A] hover:border-[#0A0A0A]"
          >
            <motion.span
              animate={loading ? { rotate: 360 } : { rotate: 0 }}
              transition={loading ? { repeat: Infinity, duration: 0.85, ease: "linear" } : {}}
              className="inline-flex"
            >
              <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.8} />
            </motion.span>
          </motion.button>
        </div>
      </div>

      {/* Live device traffic summary strip */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6">
          <p className="text-xs font-medium text-[#6B6B66]">Combined device traffic</p>
          <p className="metric-display mt-2.5 text-3xl text-[#0A0A0A]">
            {formatBytes(totalAcrossDevices)}
          </p>
          <p className="mt-2 text-xs text-[#6B6B66]">Tracked across connected devices</p>
        </div>

        <div className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6">
          <p className="text-xs font-medium text-[#6B6B66]">Active download right now</p>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="metric-display text-3xl text-[#0A0A0A]">{downNow.value}</span>
            <span className="text-sm font-medium text-[#6B6B66]">{downNow.unit}</span>
          </div>
          <p className="mt-2 text-xs text-[#6B6B66]">Sum of all active WiFi clients</p>
        </div>

        <div className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6">
          <p className="text-xs font-medium text-[#6B6B66]">Active upload right now</p>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="metric-display text-3xl text-[#0A0A0A]">{upNow.value}</span>
            <span className="text-sm font-medium text-[#6B6B66]">{upNow.unit}</span>
          </div>
          <p className="mt-2 text-xs text-[#6B6B66]">Sum of all active WiFi clients</p>
        </div>
      </div>

      {notice ? <p className="text-sm font-medium text-[#6B6B66]">{notice}</p> : null}

      {/* Active connected devices */}
      <div className="space-y-3.5">
        {loading && !data ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-28 animate-pulse rounded-3xl border border-[#ECECE8] bg-[#F8F8F6]"
              />
            ))}
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-12 text-center text-sm text-[#6B6B66]">
            No connected devices match this view.
          </div>
        ) : (
          filteredDevices.map((dev) => {
            const isEditing = editingMac === dev.mac;
            const displayName = dev.nickname || dev.hostname;
            const sharePct =
              totalAcrossDevices > 0
                ? Math.min(100, Math.max(2, Math.round((dev.totalBytes / totalAcrossDevices) * 100)))
                : 0;
            const devDown = formatSpeed(dev.downloadSpeedBps);
            const devUp = formatSpeed(dev.uploadSpeedBps);
            const signalLabel = wifiSignalWord(dev.wifiRssi);
            const isActiveTraffic = dev.downloadSpeedBps > 12_000 || dev.uploadSpeedBps > 12_000;

            return (
              <motion.div
                key={dev.mac}
                layout
                transition={{ type: "spring", stiffness: 360, damping: 32 }}
                className="rounded-3xl border border-[#ECECE8] bg-white p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-6">
                  {/* Left: identity & connection */}
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-base font-semibold text-[#0A0A0A]">{displayName}</span>
                      <span className="rounded-full bg-[#F8F8F6] px-3 py-1 text-xs font-medium text-[#0A0A0A]">
                        {connectionLabel(dev.connection)}
                      </span>
                      {signalLabel ? (
                        <span className="rounded-full bg-[#F8F8F6] px-3 py-1 text-xs text-[#6B6B66]">
                          {signalLabel}
                        </span>
                      ) : null}
                      {isActiveTraffic ? (
                        <span className="rounded-full bg-[#FFF9DB] px-3 py-1 text-xs font-semibold text-[#0A0A0A] tabular-num">
                          Down {devDown.value} {devDown.unit}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-5 text-xs text-[#6B6B66] tabular-num">
                      <span>{dev.ip}</span>
                      <span>{dev.mac}</span>
                      {dev.nickname &&
                      dev.hostname &&
                      dev.hostname !== "Unnamed device" &&
                      dev.nickname !== dev.hostname ? (
                        <span>{dev.hostname}</span>
                      ) : null}
                    </div>

                    {/* Visual share bar */}
                    <div className="max-w-md pt-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F2F2EE]">
                        <motion.div
                          initial={false}
                          animate={{ width: `${sharePct}%` }}
                          transition={{ type: "spring", stiffness: 240, damping: 28 }}
                          className="h-full rounded-full bg-[#FFCC00]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right: per-device data consumed + actions */}
                  <div className="flex flex-wrap items-center gap-6">
                    <div className="text-left sm:text-right">
                      <p className="text-lg font-semibold text-[#0A0A0A] tabular-num">
                        {formatBytes(dev.totalBytes)}
                        {dev.routerCounterCapped ? "+" : ""}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6B6B66] tabular-num">
                        Down {formatBytes(dev.downloadBytes)} Up {formatBytes(dev.uploadBytes)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#8E8E87] tabular-num">
                        Live {devDown.value} {devDown.unit} down and {devUp.value} {devUp.unit} up
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        onClick={() => (isEditing ? setEditingMac(null) : startEdit(dev))}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E0] bg-white px-4 py-2 text-xs font-semibold text-[#0A0A0A] hover:border-[#0A0A0A]"
                      >
                        <HugeiconsIcon icon={Edit02Icon} size={14} strokeWidth={1.8} />
                        Rename
                      </motion.button>

                      {dev.connection !== "wired" ? (
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() =>
                            setPendingBlock({
                              mac: dev.mac,
                              label: displayName,
                              hostname: dev.hostname,
                              block: true,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F8F6] px-4 py-2 text-xs font-semibold text-[#6B6B66] transition-colors hover:bg-[#FEE2E2] hover:text-[#DC2626]"
                        >
                          <HugeiconsIcon icon={UnavailableIcon} size={14} strokeWidth={1.8} />
                          Pause
                        </motion.button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <AnimatePresence>
                  {isEditing ? (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#ECECE8] pt-5 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-6">
                          <CustomInput
                            label="Friendly name"
                            placeholder="Living room TV"
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <CustomDropdown
                            label="Type"
                            value={draftType}
                            options={DEVICE_TYPES}
                            onChange={setDraftType}
                          />
                        </div>
                        <div className="flex justify-end gap-2 sm:col-span-3">
                          <button
                            type="button"
                            onClick={() => setEditingMac(null)}
                            className="rounded-full bg-[#F8F8F6] px-4 py-3 text-xs font-semibold text-[#6B6B66]"
                          >
                            Cancel
                          </button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.97 }}
                            disabled={savingAlias}
                            onClick={() => void saveAlias(dev.mac)}
                            className="rounded-full bg-[#FFCC00] px-5 py-3 text-xs font-semibold text-[#0A0A0A] hover:bg-[#F2C200]"
                          >
                            Save
                          </motion.button>
                        </div>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </motion.div>
            );
          })
        )}
      </div>

      {anyCapped ? (
        <p className="text-xs leading-relaxed text-[#6B6B66]">
          Devices marked with a plus sign passed the indoor router counter limit of 2.15 GB. O-I-DU keeps adding their ongoing live usage locally in SQLite while running.
        </p>
      ) : null}

      {/* Paused / blocked devices */}
      {(data?.blockedList.length ?? 0) > 0 ? (
        <section className="space-y-3 pt-4">
          <h3 className="text-base font-semibold text-[#0A0A0A]">Paused devices</h3>
          {data!.blockedList.map((b) => (
            <div
              key={b.mac}
              className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#ECECE8] bg-[#F8F8F6] p-6"
            >
              <div>
                <p className="text-sm font-semibold text-[#0A0A0A]">
                  {b.nickname || b.hostname}
                </p>
                <p className="mt-1 text-xs text-[#6B6B66] tabular-num">{b.mac}</p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() =>
                  setPendingBlock({
                    mac: b.mac,
                    label: b.nickname || b.hostname,
                    hostname: b.hostname,
                    block: false,
                  })
                }
                className="rounded-full bg-[#0A0A0A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#222220]"
              >
                Allow access
              </motion.button>
            </div>
          ))}
        </section>
      ) : null}

      <ConfirmModal
        open={Boolean(pendingBlock)}
        title={
          pendingBlock?.block
            ? `Pause WiFi for ${pendingBlock.label}?`
            : `Allow WiFi for ${pendingBlock?.label}?`
        }
        description={
          pendingBlock?.block
            ? "This device will be disconnected from your indoor WiFi until you allow it again."
            : "This device will be able to reconnect to your indoor WiFi right away."
        }
        confirmLabel={pendingBlock?.block ? "Pause device" : "Allow access"}
        destructive={Boolean(pendingBlock?.block)}
        busy={blocking}
        onCancel={() => setPendingBlock(null)}
        onConfirm={confirmBlock}
      />
    </div>
  );
}

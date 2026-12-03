// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { iduClient } from "../clients/idu.js";
import { oduClient } from "../clients/odu.js";
import {
  clearCalibrationSnapshot,
  getCalibrationSnapshot,
  saveCalibrationSnapshot,
} from "../db/store.js";

export interface CalibrationSnapshotData {
  odu: {
    netSelect: string;
  };
  idu: {
    wifiCoverage: string;
    autoOptimizeChannel: string;
    upnpEnabled: string;
    dmzEnabled: string;
    dmzIp: string;
    remoteManagement: string;
    wanPingFilter: string;
    chip0: {
      countryCode: string;
      channel: string;
      bandWidth: string;
      band: string;
      wirelessMode: string;
    };
    chip1: {
      countryCode: string;
      channel: string;
      bandWidth: string;
      band: string;
      wirelessMode: string;
    };
  };
}

export interface CalibrationItem {
  id: string;
  unit: "Outdoor antenna" | "Indoor WiFi";
  title: string;
  explanation: string;
  currentLabel: string;
  targetLabel: string;
  alreadyOptimal: boolean;
}

export interface CalibrationState {
  items: CalibrationItem[];
  changesNeeded: number;
  allOptimal: boolean;
  hasSnapshot: boolean;
  snapshotAppliedAt: number | null;
  snapshotChangedCount: number;
}

const TARGET_ODU_NET_SELECT = "LTE_AND_5G";
const TARGET_IDU_COVERAGE = "long_mode";
const TARGET_IDU_2G_BW = "0"; // 20 MHz
const TARGET_IDU_5G_BW = "4"; // 20/40/80 MHz wide

function describeNetSelect(val: string): string {
  switch (val) {
    case "LTE_AND_5G":
      return "5G and 4G only";
    case "WL_AND_5G":
    case "NETWORK_auto":
      return "All networks including 3G";
    case "Only_5G":
      return "5G standalone only";
    case "Only_LTE":
      return "4G only";
    case "WCDMA_AND_LTE":
      return "4G and 3G";
    default:
      return val || "Automatic";
  }
}

function describeCoverage(val: string): string {
  if (val === "long_mode") return "Long reach";
  if (val === "medium_mode") return "Medium reach";
  if (val === "short_mode") return "Short reach";
  return val || "Standard";
}

function describe2gBandwidth(val: string): string {
  if (val === "0") return "20 MHz clean";
  if (val === "1") return "20 and 40 MHz mixed";
  if (val === "2") return "40 MHz wide";
  return `Mode ${val}`;
}

function describe5gBandwidth(val: string): string {
  if (val === "4") return "80 MHz wide";
  if (val === "1") return "40 MHz";
  if (val === "0") return "20 MHz narrow";
  return `Mode ${val}`;
}

async function readLiveSnapshot(): Promise<CalibrationSnapshotData> {
  const [oduNet, iduRaw] = await Promise.all([
    oduClient.getNetworkSelection(),
    iduClient.getCalibrationRaw(),
  ]);
  return {
    odu: {
      netSelect: oduNet.netSelect,
    },
    idu: iduRaw,
  };
}

function buildStateFromRaw(raw: CalibrationSnapshotData): CalibrationState {
  const items: CalibrationItem[] = [
    {
      id: "odu_net_select",
      unit: "Outdoor antenna",
      title: "5G and 4G network lock",
      explanation:
        "Stops the outdoor antenna from dropping down to slow 3G during brief tower dips while keeping both 5G and 4G anchor bands active.",
      currentLabel: describeNetSelect(raw.odu.netSelect),
      targetLabel: "5G and 4G only",
      alreadyOptimal: raw.odu.netSelect === TARGET_ODU_NET_SELECT,
    },
    {
      id: "idu_auto_channel",
      unit: "Indoor WiFi",
      title: "Automatic WiFi channel tuning",
      explanation:
        "Lets your indoor router periodically scan for quieter channels so nearby neighbor routers do not slow down your WiFi.",
      currentLabel: raw.idu.autoOptimizeChannel === "1" ? "Enabled" : "Off",
      targetLabel: "Enabled",
      alreadyOptimal: raw.idu.autoOptimizeChannel === "1",
    },
    {
      id: "idu_2g_bw",
      unit: "Indoor WiFi",
      title: "Clean 2.4 GHz channel width",
      explanation:
        "Uses a focused 20 MHz lane on 2.4 GHz to prevent overlap interference from nearby WiFi networks and keep smart devices stable.",
      currentLabel: describe2gBandwidth(raw.idu.chip0.bandWidth),
      targetLabel: "20 MHz clean",
      alreadyOptimal: raw.idu.chip0.bandWidth === TARGET_IDU_2G_BW,
    },
    {
      id: "idu_5g_bw",
      unit: "Indoor WiFi",
      title: "Wide 5 GHz channel width",
      explanation:
        "Keeps the full 80 MHz lane open on 5 GHz so phones and laptops can pull full 5G internet speeds over WiFi.",
      currentLabel: describe5gBandwidth(raw.idu.chip1.bandWidth),
      targetLabel: "80 MHz wide",
      alreadyOptimal: raw.idu.chip1.bandWidth === TARGET_IDU_5G_BW,
    },
    {
      id: "idu_coverage",
      unit: "Indoor WiFi",
      title: "Maximum WiFi reach",
      explanation:
        "Runs indoor WiFi transmit power at full reach for stronger signal across rooms and walls.",
      currentLabel: describeCoverage(raw.idu.wifiCoverage),
      targetLabel: "Long reach",
      alreadyOptimal: raw.idu.wifiCoverage === TARGET_IDU_COVERAGE,
    },
    {
      id: "idu_upnp",
      unit: "Indoor WiFi",
      title: "Turn off UPnP auto ports",
      explanation:
        "Prevents background apps or smart devices from silently opening incoming firewall ports on your home network.",
      currentLabel: raw.idu.upnpEnabled === "1" ? "Enabled" : "Off",
      targetLabel: "Off",
      alreadyOptimal: raw.idu.upnpEnabled !== "1",
    },
    {
      id: "idu_dmz",
      unit: "Indoor WiFi",
      title: "Turn off DMZ exposure",
      explanation:
        "Makes sure no device on your home WiFi is left completely exposed outside the router firewall.",
      currentLabel: raw.idu.dmzEnabled === "1" ? "Enabled" : "Off",
      targetLabel: "Off",
      alreadyOptimal: raw.idu.dmzEnabled !== "1",
    },
    {
      id: "idu_firewall",
      unit: "Indoor WiFi",
      title: "Block external router login and ping",
      explanation:
        "Stops anyone outside your home network from reaching your router admin page or probing your public connection.",
      currentLabel:
        raw.idu.remoteManagement === "1" || raw.idu.wanPingFilter === "1"
          ? "Partially open"
          : "Blocked",
      targetLabel: "Blocked",
      alreadyOptimal: raw.idu.remoteManagement !== "1" && raw.idu.wanPingFilter !== "1",
    },
  ];

  const changesNeeded = items.filter((i) => !i.alreadyOptimal).length;
  const saved = getCalibrationSnapshot<CalibrationSnapshotData>();

  return {
    items,
    changesNeeded,
    allOptimal: changesNeeded === 0,
    hasSnapshot: Boolean(saved),
    snapshotAppliedAt: saved?.appliedAt ?? null,
    snapshotChangedCount: saved?.changedCount ?? 0,
  };
}

export async function getCalibrationState(): Promise<CalibrationState> {
  const raw = await readLiveSnapshot();
  return buildStateFromRaw(raw);
}

export async function applyCalibration(): Promise<{
  ok: boolean;
  applied: string[];
  errors: string[];
  state: CalibrationState;
}> {
  const before = await readLiveSnapshot();
  const preview = buildStateFromRaw(before);

  if (preview.changesNeeded === 0) {
    return {
      ok: true,
      applied: [],
      errors: [],
      state: preview,
    };
  }

  // Save encrypted pre-change snapshot BEFORE touching either router
  saveCalibrationSnapshot(before, preview.changesNeeded);

  const applied: string[] = [];
  const errors: string[] = [];

  // 1. Non-disruptive security and outdoor network mode changes first
  if (before.idu.upnpEnabled === "1") {
    try {
      await iduClient.setUpnp(false);
      applied.push("Turn off UPnP auto ports");
    } catch {
      errors.push("Could not disable UPnP");
    }
  }

  if (before.idu.dmzEnabled === "1") {
    try {
      await iduClient.setDmz(false);
      applied.push("Turn off DMZ exposure");
    } catch {
      errors.push("Could not disable DMZ");
    }
  }

  if (before.idu.remoteManagement === "1" || before.idu.wanPingFilter === "1") {
    try {
      await iduClient.setSystemSecurity(false, false);
      applied.push("Block external router login and ping");
    } catch {
      errors.push("Could not update firewall protection");
    }
  }

  if (before.odu.netSelect !== TARGET_ODU_NET_SELECT) {
    try {
      await oduClient.setNetworkSelection(TARGET_ODU_NET_SELECT);
      applied.push("5G and 4G network lock");
    } catch {
      errors.push("Could not set outdoor 5G and 4G network mode");
    }
  }

  // 2. WiFi radio changes last (brief WiFi pause may happen as radio applies)
  if (before.idu.wifiCoverage !== TARGET_IDU_COVERAGE) {
    try {
      await iduClient.setWifiCoverage(TARGET_IDU_COVERAGE);
      applied.push("Maximum WiFi reach");
    } catch {
      errors.push("Could not set maximum WiFi reach");
    }
  }

  if (before.idu.chip0.bandWidth !== TARGET_IDU_2G_BW) {
    try {
      await iduClient.setWifiChipBandwidth({
        chipIndex: "0",
        ...before.idu.chip0,
        bandWidth: TARGET_IDU_2G_BW,
      });
      applied.push("Clean 2.4 GHz channel width");
    } catch {
      errors.push("Could not update 2.4 GHz channel width");
    }
  }

  if (before.idu.chip1.bandWidth !== TARGET_IDU_5G_BW) {
    try {
      await iduClient.setWifiChipBandwidth({
        chipIndex: "1",
        ...before.idu.chip1,
        bandWidth: TARGET_IDU_5G_BW,
      });
      applied.push("Wide 5 GHz channel width");
    } catch {
      errors.push("Could not update 5 GHz channel width");
    }
  }

  if (before.idu.autoOptimizeChannel !== "1") {
    try {
      await iduClient.setAutoOptimizeChannel(true, false);
      applied.push("Automatic WiFi channel tuning");
    } catch {
      errors.push("Could not enable automatic WiFi channel tuning");
    }
  }

  // Brief settle pause before re-reading live state
  await new Promise((r) => setTimeout(r, 1200));

  let nextState: CalibrationState;
  try {
    nextState = await getCalibrationState();
  } catch {
    nextState = buildStateFromRaw(before);
  }

  return {
    ok: errors.length === 0,
    applied,
    errors,
    state: nextState,
  };
}

export async function revertCalibration(): Promise<{
  ok: boolean;
  restored: string[];
  errors: string[];
  state: CalibrationState;
}> {
  const saved = getCalibrationSnapshot<CalibrationSnapshotData>();
  if (!saved) {
    throw new Error("No previous router backup snapshot is saved");
  }

  const prev = saved.snapshot;
  const current = await readLiveSnapshot();
  const restored: string[] = [];
  const errors: string[] = [];

  if (current.idu.upnpEnabled !== prev.idu.upnpEnabled) {
    try {
      await iduClient.setUpnp(prev.idu.upnpEnabled === "1");
      restored.push("UPnP");
    } catch {
      errors.push("Could not restore UPnP");
    }
  }

  if (current.idu.dmzEnabled !== prev.idu.dmzEnabled) {
    try {
      await iduClient.setDmz(prev.idu.dmzEnabled === "1", prev.idu.dmzIp);
      restored.push("DMZ");
    } catch {
      errors.push("Could not restore DMZ");
    }
  }

  if (
    current.idu.remoteManagement !== prev.idu.remoteManagement ||
    current.idu.wanPingFilter !== prev.idu.wanPingFilter
  ) {
    try {
      await iduClient.setSystemSecurity(
        prev.idu.remoteManagement === "1",
        prev.idu.wanPingFilter === "1"
      );
      restored.push("Firewall protection");
    } catch {
      errors.push("Could not restore firewall settings");
    }
  }

  if (current.odu.netSelect !== prev.odu.netSelect) {
    try {
      await oduClient.setNetworkSelection(prev.odu.netSelect);
      restored.push("Outdoor network mode");
    } catch {
      errors.push("Could not restore outdoor network mode");
    }
  }

  if (current.idu.wifiCoverage !== prev.idu.wifiCoverage) {
    try {
      await iduClient.setWifiCoverage(prev.idu.wifiCoverage);
      restored.push("WiFi reach");
    } catch {
      errors.push("Could not restore WiFi reach");
    }
  }

  if (current.idu.chip0.bandWidth !== prev.idu.chip0.bandWidth) {
    try {
      await iduClient.setWifiChipBandwidth({
        chipIndex: "0",
        ...prev.idu.chip0,
      });
      restored.push("2.4 GHz channel width");
    } catch {
      errors.push("Could not restore 2.4 GHz channel width");
    }
  }

  if (current.idu.chip1.bandWidth !== prev.idu.chip1.bandWidth) {
    try {
      await iduClient.setWifiChipBandwidth({
        chipIndex: "1",
        ...prev.idu.chip1,
      });
      restored.push("5 GHz channel width");
    } catch {
      errors.push("Could not restore 5 GHz channel width");
    }
  }

  if (current.idu.autoOptimizeChannel !== prev.idu.autoOptimizeChannel) {
    try {
      await iduClient.setAutoOptimizeChannel(prev.idu.autoOptimizeChannel === "1", false);
      restored.push("Automatic WiFi channel tuning");
    } catch {
      errors.push("Could not restore WiFi channel tuning");
    }
  }

  if (errors.length === 0) {
    clearCalibrationSnapshot();
  }

  await new Promise((r) => setTimeout(r, 1200));
  const nextState = await getCalibrationState();

  return {
    ok: errors.length === 0,
    restored,
    errors,
    state: nextState,
  };
}

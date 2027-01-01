// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

export interface AuthStatus {
  lockEnabled: boolean;
  unlocked: boolean;
  hasIduPassword: boolean;
  hasOduPassword: boolean;
  vaultReady: boolean;
  keyStorage: "keychain" | "dpapi" | "keyfile";
  hosts: { iduHost: string; oduHost: string };
}

export interface LanStatus {
  enabled: boolean;
  listening: boolean;
  ip: string | null;
  port: number;
  url: string | null;
  lockRequired: boolean;
  qrDataUrl: string;
}

export interface PlanConfig {
  planName: string;
  phoneNumber: string;
  isUnlimited: boolean;
  quotaGb: number | null;
  purchaseDate: string;
  expiryDate: string;
  source: "manual" | "sms" | "estimated";
  notes: string;
  updatedAt: number;
}

export interface SignalHistoryPoint {
  ts: number;
  networkType: string;
  signalBars: number;
  nrRsrp: number | null;
  nrSinr: number | null;
  lteRsrp: number | null;
}

export interface OverviewResponse {
  fetchedAt: number;
  odu: {
    host: string;
    public: {
      reachable: boolean;
      operator: string;
      networkType: string;
      wanMode: string;
      wanStatus: string;
      simState: string;
      signalBars: number;
      nr: {
        band: string | null;
        bandwidthMhz: number | null;
        rsrp: number | null;
        rsrq: number | null;
        sinr: number | null;
        rssi: number | null;
        pci: string | null;
      };
      lte: {
        band: string | null;
        bandwidthMhz: number | null;
        rsrp: number | null;
        rsrq: number | null;
        sinr: number | null;
        cellId: string | null;
        caBands: string[];
      };
      error?: string;
    };
    stats: {
      authenticated: boolean;
      rxSpeedBps: number;
      txSpeedBps: number;
      sessionUptimeSec: number;
      monthRxBytes: number;
      monthTxBytes: number;
      monthTotalBytes: number;
      monthTimeSec: number;
      unreadSmsCount: number;
      imei: string;
      imsi: string;
      firmware: string;
      modelName: string;
      wanIpv4: string;
      error?: string;
    };
  };
  idu: {
    host: string;
    status: {
      reachable: boolean;
      authenticated: boolean;
      modelName: string;
      firmware: string;
      wanIp: string;
      wanGateway: string;
      lanIp: string;
      wanConnected: boolean;
      wifi2gName: string;
      wifi5gName: string;
      wifi2gEnabled: boolean;
      wifi5gEnabled: boolean;
      wirelessCount: number;
      wiredCount: number;
      error?: string;
    };
  };
  plan: PlanConfig;
  signalHistory: SignalHistoryPoint[];
  security: {
    encryption: string;
    keyStorage: "keychain" | "dpapi" | "keyfile";
    lockEnabled: boolean;
    hasIduPassword: boolean;
    hasOduPassword: boolean;
  };
}

export type UsageTrendRange = "24h" | "7d" | "30d" | "all";

export interface UsageTrendResponse {
  range: UsageTrendRange;
  points: Array<{
    bucket: string;
    label: string;
    bytes: number;
    cumulativeBytes: number;
  }>;
  totalPeriodBytes: number;
  dailyAverageBytes: number;
  projectedMonthlyBytes: number;
  latestMonthlyBytes: number;
  sampleCount: number;
}

export interface SmsItem {
  id: string;
  sender: string;
  body: string;
  receivedAt: string;
  isUnread: boolean;
  tag: string;
  direction: "incoming" | "outgoing";
}

export interface ExtractedOtp {
  code: string;
  sender: string;
  receivedAt: string;
  smsId: string;
  preview: string;
}

export interface SmsResponse {
  messages: SmsItem[];
  latestOtp: ExtractedOtp | null;
  fromCache: boolean;
  needsAuth: boolean;
  error?: string;
}

export interface UssdHistoryEntry {
  id: number;
  code: string;
  response: string;
  createdAt: number;
}

export interface DeviceItem {
  mac: string;
  ip: string;
  hostname: string;
  connection: "wifi2g" | "wifi5g" | "wired";
  blocked: boolean;
  downloadBytes: number;
  uploadBytes: number;
  totalBytes: number;
  downloadSpeedBps: number;
  uploadSpeedBps: number;
  routerCounterCapped: boolean;
  wifiRssi: number | null;
  nickname: string;
  deviceType: "laptop" | "phone" | "tablet" | "tv" | "console" | "device";
}

export interface DevicesResponse {
  devices: DeviceItem[];
  blockedList: Array<{ mac: string; hostname: string; nickname: string }>;
  aclMode?: string;
  needsAuth: boolean;
  error?: string;
}

export interface WifiResponse {
  needsAuth: boolean;
  wifi: {
    band2g: {
      enabled: boolean;
      ssid: string;
      password: string;
      hidden: boolean;
      authMode: string;
      qrDataUrl: string;
    };
    band5g: {
      enabled: boolean;
      ssid: string;
      password: string;
      hidden: boolean;
      authMode: string;
      qrDataUrl: string;
    };
    coverageMode: string;
  } | null;
  error?: string;
}

export interface LatencyReport {
  checkedAt: number;
  hops: Array<{
    id: "idu" | "odu" | "internet";
    label: string;
    host: string;
    reachable: boolean;
    latencyMs: number | null;
  }>;
  summary: string;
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

class ApiError extends Error {
  status: number;
  locked?: boolean;
  constructor(message: string, status: number, locked?: boolean) {
    super(message);
    this.status = status;
    this.locked = locked;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.body ? { "Content-Type": "application/json" } : {}),
    "X-OIDU-CSRF": "1",
    ...(init?.headers as Record<string, string> | undefined),
  };

  const res = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(data.error || `Request failed with status ${res.status}`),
      res.status,
      Boolean(data.locked)
    );
  }
  return data as T;
}

export const api = {
  getAuthStatus: () => request<AuthStatus>("/api/auth/status"),
  unlock: (passcode: string) =>
    request<{ ok: boolean }>("/api/auth/unlock", {
      method: "POST",
      body: JSON.stringify({ passcode }),
    }),
  lock: () => request<{ ok: boolean }>("/api/auth/lock", { method: "POST" }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  saveCredentials: (payload: {
    iduHost?: string;
    oduHost?: string;
    iduPassword?: string;
    oduPassword?: string;
  }) =>
    request<{ ok: boolean; hasIduPassword: boolean; hasOduPassword: boolean }>(
      "/api/vault/credentials",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  saveAppLock: (payload: { enabled: boolean; passcode?: string; currentPasscode?: string }) =>
    request<{ ok: boolean; lockEnabled: boolean }>("/api/vault/applock", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getOverview: () => request<OverviewResponse>("/api/overview"),
  getUsageTrend: (range: UsageTrendRange) =>
    request<UsageTrendResponse>(`/api/usage/trend?range=${range}`),
  updatePlan: (payload: Omit<PlanConfig, "updatedAt">) =>
    request<PlanConfig>("/api/plan", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  syncPlanFromSms: () =>
    request<{ plan: PlanConfig; foundExpiry: boolean; foundPhone: boolean; renewed?: boolean }>(
      "/api/plan/sync-sms",
      {
        method: "POST",
      }
    ),
  getSms: () => request<SmsResponse>("/api/sms"),
  sendSms: (number: string, message: string) =>
    request<{ ok: boolean }>("/api/sms/send", {
      method: "POST",
      body: JSON.stringify({ number, message }),
    }),
  markSmsRead: (ids: string[]) =>
    request<{ ok: boolean }>("/api/sms/read", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  deleteSms: (id: string) => request<{ ok: boolean }>(`/api/sms/${id}`, { method: "DELETE" }),
  getUssdHistory: () =>
    request<{ history: UssdHistoryEntry[]; needsAuth: boolean }>("/api/ussd/history"),
  sendUssd: (code: string) =>
    request<{ ok: boolean; entry: UssdHistoryEntry }>("/api/ussd/send", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  getDevices: () => request<DevicesResponse>("/api/devices"),
  saveDeviceAlias: (mac: string, nickname: string, deviceType: DeviceItem["deviceType"]) =>
    request<{ ok: boolean }>(`/api/devices/${encodeURIComponent(mac)}/alias`, {
      method: "PUT",
      body: JSON.stringify({ nickname, deviceType }),
    }),
  setDeviceBlocked: (mac: string, hostname: string, blocked: boolean) =>
    request<{ ok: boolean }>(`/api/devices/${encodeURIComponent(mac)}/block`, {
      method: "POST",
      body: JSON.stringify({ hostname, blocked }),
    }),
  getWifi: () => request<WifiResponse>("/api/wifi"),
  getLan: () => request<LanStatus>("/api/lan"),
  setLan: (enabled: boolean) =>
    request<LanStatus>("/api/lan", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  getLatency: () => request<LatencyReport>("/api/latency"),
  getCalibration: () => request<CalibrationState>("/api/calibration"),
  applyCalibration: () =>
    request<{ ok: boolean; applied: string[]; errors: string[]; state: CalibrationState }>(
      "/api/calibration/apply",
      { method: "POST" }
    ),
  revertCalibration: () =>
    request<{ ok: boolean; restored: string[]; errors: string[]; state: CalibrationState }>(
      "/api/calibration/revert",
      { method: "POST" }
    ),
  reboot: (target: "idu" | "odu") =>
    request<{ ok: boolean; target: "idu" | "odu" }>("/api/reboot", {
      method: "POST",
      body: JSON.stringify({ target }),
    }),
};

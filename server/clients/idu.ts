// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { sha256Upper } from "../security/crypto.js";
import { getEncryptedSecret, getRouterHosts } from "../db/store.js";

export interface IduStatus {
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
}

export interface IduDevice {
  mac: string;
  ip: string;
  hostname: string;
  connection: "wifi2g" | "wifi5g" | "wired";
  blocked: boolean;
  /** Bytes downloaded by the client (router tx_total) */
  downloadBytes: number;
  /** Bytes uploaded by the client (router rx_total) */
  uploadBytes: number;
  /** Live client download speed in bytes/sec (router tx_speed) */
  downloadSpeedBps: number;
  /** Live client upload speed in bytes/sec (router rx_speed) */
  uploadSpeedBps: number;
  /** True when ZTE 32-bit signed counter saturated at ~2.15 GB */
  routerCounterCapped: boolean;
  wifiRssi: number | null;
}

const INT32_MAX = 2147483647;
const INT32_MIN = -2147483648;

function parseZteCounter(raw: unknown): { bytes: number; capped: boolean } {
  const n = Number(raw);
  if (!Number.isFinite(n)) return { bytes: 0, capped: false };
  if (n >= INT32_MAX || n <= INT32_MIN) {
    return { bytes: INT32_MAX, capped: true };
  }
  if (n < 0) {
    // Wrapped signed 32-bit integer -> unsigned 32-bit value
    return { bytes: n >>> 0, capped: true };
  }
  return { bytes: Math.round(n), capped: false };
}

function cleanHostname(raw: unknown, fallback: string): string {
  const s = String(raw ?? "").trim();
  if (!s || /^[-_\s]+$/.test(s)) return fallback;
  return s;
}

function parseWifiBand(ssidIdxRaw: unknown): "wifi2g" | "wifi5g" {
  const s = String(ssidIdxRaw ?? "").trim().toUpperCase();
  if (s.includes("5G") || s === "1" || s === "2" || s === "5") return "wifi5g";
  return "wifi2g";
}

export interface IduWifiCredentials {
  band2g: {
    enabled: boolean;
    ssid: string;
    password: string;
    hidden: boolean;
    authMode: string;
  };
  band5g: {
    enabled: boolean;
    ssid: string;
    password: string;
    hidden: boolean;
    authMode: string;
  };
  coverageMode: string;
}

function b64Decode(val: string | undefined): string {
  if (!val) return "";
  try {
    return Buffer.from(val, "base64").toString("utf8");
  } catch {
    return val;
  }
}

class IduClient {
  private cookie = "";
  private lastLoginAt = 0;
  private waInnerVersion = "";
  private crVersion = "";
  private loginPromise: Promise<void> | null = null;

  private getBaseUrl(): string {
    const { iduHost } = getRouterHosts();
    return `http://${iduHost}`;
  }

  private captureCookies(res: Response): void {
    const headers = res.headers as unknown as { getSetCookie?: () => string[] };
    const setCookies =
      typeof headers.getSetCookie === "function"
        ? headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie") as string]
          : [];

    if (!setCookies.length) return;
    const jar = new Map<string, string>();
    for (const part of this.cookie.split(";")) {
      const idx = part.indexOf("=");
      if (idx > 0) jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
    for (const raw of setCookies) {
      const first = raw.split(";")[0];
      const idx = first.indexOf("=");
      if (idx > 0) jar.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
    }
    this.cookie = Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  private async goformGet(
    params: Record<string, string>,
    timeoutMs = 6000
  ): Promise<Record<string, unknown>> {
    const qs = new URLSearchParams({ isTest: "false", ...params, _: String(Date.now()) });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        Referer: `${this.getBaseUrl()}/index.html`,
        "X-Requested-With": "XMLHttpRequest",
      };
      if (this.cookie) headers.Cookie = this.cookie;

      const res = await fetch(`${this.getBaseUrl()}/goform/goform_get_cmd_process?${qs}`, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
      this.captureCookies(res);
      if (!res.ok) throw new Error(`IDU HTTP ${res.status}`);
      return (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  }

  private async goformPost(
    params: Record<string, string>,
    includeAd = true,
    timeoutMs = 7000
  ): Promise<Record<string, unknown>> {
    const payload: Record<string, string> = { isTest: "false", ...params };

    if (includeAd && params.goformId !== "LOGIN") {
      if (!this.waInnerVersion || !this.crVersion) {
        const ver = await this.goformGet({
          cmd: "wa_inner_version,cr_version",
          multi_data: "1",
        });
        this.waInnerVersion = String(ver.wa_inner_version ?? "");
        this.crVersion = String(ver.cr_version ?? "");
      }
      const rdRes = await this.goformGet({ cmd: "RD" });
      const rd = String(rdRes.RD ?? "");
      if (rd) {
        const prefix = sha256Upper(`${this.waInnerVersion}${this.crVersion}`);
        payload.AD = sha256Upper(`${prefix}${rd}`);
      }
    }

    const body = new URLSearchParams(payload).toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        Referer: `${this.getBaseUrl()}/index.html`,
        Origin: this.getBaseUrl(),
        "X-Requested-With": "XMLHttpRequest",
      };
      if (this.cookie) headers.Cookie = this.cookie;

      const res = await fetch(`${this.getBaseUrl()}/goform/goform_set_cmd_process`, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      this.captureCookies(res);
      if (!res.ok) throw new Error(`IDU HTTP ${res.status}`);
      return (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  }

  public invalidateSession(): void {
    this.cookie = "";
    this.lastLoginAt = 0;
  }

  public async loginWithPassword(password: string): Promise<void> {
    this.cookie = "";
    const ldRes = await this.goformGet({ cmd: "LD" });
    const ld = String(ldRes.LD ?? "");
    const encodedPassword = sha256Upper(sha256Upper(password) + ld);

    const res = await this.goformPost(
      {
        goformId: "LOGIN",
        password: encodedPassword,
      },
      false
    );

    const result = String(res.result ?? "");
    if (result !== "0" && result !== "4") {
      if (result === "3") throw new Error("Incorrect indoor router password");
      if (result === "2") throw new Error("Another session is active on the indoor router");
      throw new Error(`Indoor router sign in failed (code ${result || "unknown"})`);
    }

    this.lastLoginAt = Date.now();
  }

  private async ensureSession(): Promise<void> {
    if (this.cookie && Date.now() - this.lastLoginAt < 230_000) {
      return;
    }
    if (this.loginPromise) return this.loginPromise;

    const password = getEncryptedSecret("idu_password");
    if (!password) {
      throw new Error("Indoor router password not saved in vault");
    }

    this.loginPromise = this.loginWithPassword(password).finally(() => {
      this.loginPromise = null;
    });
    return this.loginPromise;
  }

  public async getStatus(): Promise<IduStatus> {
    try {
      const data = await this.goformGet({
        cmd: "model_name,cr_version,wa_inner_version,wan_ipaddr,wan_gateway,lan_ipaddr,dhcp_wan_status,SSID1,m_SSID,RadioOff,m_ssid_enable,sta_count,lan_station_num,loginfo",
        multi_data: "1",
      });

      this.waInnerVersion = String(data.wa_inner_version ?? this.waInnerVersion);
      this.crVersion = String(data.cr_version ?? this.crVersion);

      const hasPassword = Boolean(getEncryptedSecret("idu_password"));
      let wirelessCount = Number(data.sta_count ?? 0) || 0;
      let wiredCount = Number(data.lan_station_num ?? 0) || 0;

      // If logged in or password configured, get exact device counts from station lists
      let authed = String(data.loginfo ?? "") === "ok";
      if (hasPassword) {
        try {
          await this.ensureSession();
          const [wifiRes, lanRes] = await Promise.all([
            this.goformGet({ cmd: "station_list" }),
            this.goformGet({ cmd: "lan_station_list" }),
          ]);
          if (Array.isArray(wifiRes.station_list)) wirelessCount = wifiRes.station_list.length;
          if (Array.isArray(lanRes.lan_station_list)) wiredCount = lanRes.lan_station_list.length;
          authed = true;
        } catch {
          // Keep public counts if auth fails
        }
      }

      return {
        reachable: true,
        authenticated: authed,
        modelName: String(data.model_name || "MF296A"),
        firmware: String(data.cr_version || ""),
        wanIp: String(data.wan_ipaddr || ""),
        wanGateway: String(data.wan_gateway || ""),
        lanIp: String(data.lan_ipaddr || "192.168.0.1"),
        wanConnected: String(data.dhcp_wan_status) === "1" || Boolean(data.wan_ipaddr),
        wifi2gName: String(data.SSID1 || ""),
        wifi5gName: String(data.m_SSID || ""),
        wifi2gEnabled: String(data.RadioOff) !== "0",
        wifi5gEnabled: String(data.m_ssid_enable) !== "0",
        wirelessCount,
        wiredCount,
      };
    } catch (err) {
      return {
        reachable: false,
        authenticated: false,
        modelName: "MF296A",
        firmware: "",
        wanIp: "",
        wanGateway: "",
        lanIp: "192.168.0.1",
        wanConnected: false,
        wifi2gName: "",
        wifi5gName: "",
        wifi2gEnabled: false,
        wifi5gEnabled: false,
        wirelessCount: 0,
        wiredCount: 0,
        error: err instanceof Error ? err.message : "Indoor router unreachable",
      };
    }
  }

  public async getConnectedDevices(): Promise<{
    devices: IduDevice[];
    blockedList: Array<{ mac: string; hostname: string }>;
    aclMode: string;
  }> {
    await this.ensureSession();

    const [wifiRes, lanRes, aclRes] = await Promise.all([
      this.goformGet({ cmd: "station_list" }),
      this.goformGet({ cmd: "lan_station_list" }),
      this.goformGet({
        cmd: "ACL_mode,wifi_mac_black_list,wifi_hostname_black_list",
        multi_data: "1",
      }),
    ]);

    const rawBlackMacs = String(aclRes.wifi_mac_black_list ?? "")
      .split(";")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const rawBlackHosts = String(aclRes.wifi_hostname_black_list ?? "")
      .split(";")
      .map((s) => s.trim());

    const blockedSet = new Set(rawBlackMacs);
    const blockedList = rawBlackMacs.map((mac, i) => ({
      mac,
      hostname: rawBlackHosts[i] || "Blocked device",
    }));

    const devices: IduDevice[] = [];
    const seenMacs = new Set<string>();

    const wifiList = Array.isArray(wifiRes.station_list)
      ? (wifiRes.station_list as Record<string, unknown>[])
      : [];
    for (const item of wifiList) {
      const mac = String(item.mac_addr ?? "").toUpperCase();
      if (!mac || seenMacs.has(mac)) continue;
      seenMacs.add(mac);
      // From router POV: tx = sent TO client (client download), rx = received FROM client (client upload)
      const down = parseZteCounter(item.tx_total);
      const up = parseZteCounter(item.rx_total);
      const downSpeed = Math.max(0, Number(item.tx_speed) || 0);
      const upSpeed = Math.max(0, Number(item.rx_speed) || 0);
      const rssiNum = Number(item.rssi);

      devices.push({
        mac,
        ip: String(item.ip_addr ?? ""),
        hostname: cleanHostname(item.hostname, "Unnamed device"),
        connection: parseWifiBand(item.ssid_index),
        blocked: blockedSet.has(mac),
        downloadBytes: down.bytes,
        uploadBytes: up.bytes,
        downloadSpeedBps: downSpeed,
        uploadSpeedBps: upSpeed,
        routerCounterCapped: down.capped || up.capped,
        wifiRssi: Number.isFinite(rssiNum) && rssiNum < 0 ? rssiNum : null,
      });
    }

    const lanList = Array.isArray(lanRes.lan_station_list)
      ? (lanRes.lan_station_list as Record<string, unknown>[])
      : [];
    for (const item of lanList) {
      const mac = String(item.mac_addr ?? "").toUpperCase();
      if (!mac || seenMacs.has(mac)) continue;
      seenMacs.add(mac);
      const down = parseZteCounter(item.tx_total);
      const up = parseZteCounter(item.rx_total);
      devices.push({
        mac,
        ip: String(item.ip_addr ?? ""),
        hostname: cleanHostname(item.hostname, "Wired device"),
        connection: "wired",
        blocked: blockedSet.has(mac),
        downloadBytes: down.bytes,
        uploadBytes: up.bytes,
        downloadSpeedBps: Math.max(0, Number(item.tx_speed) || 0),
        uploadSpeedBps: Math.max(0, Number(item.rx_speed) || 0),
        routerCounterCapped: down.capped || up.capped,
        wifiRssi: null,
      });
    }

    return {
      devices,
      blockedList,
      aclMode: String(aclRes.ACL_mode ?? "0"),
    };
  }

  public async setDeviceBlocked(
    mac: string,
    hostname: string,
    block: boolean
  ): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const current = await this.goformGet({
      cmd: "ACL_mode,wifi_mac_black_list,wifi_hostname_black_list",
      multi_data: "1",
    });

    const macs = String(current.wifi_mac_black_list ?? "")
      .split(";")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const hosts = String(current.wifi_hostname_black_list ?? "")
      .split(";")
      .map((s) => s.trim());

    const normMac = mac.toUpperCase();
    const pairs: Array<{ mac: string; host: string }> = macs.map((m, i) => ({
      mac: m,
      host: hosts[i] || "Device",
    }));

    const existingIdx = pairs.findIndex((p) => p.mac === normMac);
    if (block && existingIdx === -1) {
      pairs.push({ mac: normMac, host: hostname.replace(/;/g, "") || "Device" });
    } else if (!block && existingIdx !== -1) {
      pairs.splice(existingIdx, 1);
    }

    const nextMode = pairs.length > 0 ? "2" : "0";
    const res = await this.goformPost({
      goformId: "WIFI_MAC_FILTER",
      ACL_mode: nextMode,
      macFilteringMode: nextMode,
      wifi_mac_black_list: pairs.map((p) => p.mac).join(";"),
      wifi_hostname_black_list: pairs.map((p) => p.host).join(";"),
    });

    return { ok: String(res.result ?? "") === "success" };
  }

  public async getWifiCredentials(): Promise<IduWifiCredentials> {
    await this.ensureSession();
    const apRes = await this.goformGet({ cmd: "queryAccessPointInfo" });
    const list = Array.isArray(apRes.ResponseList)
      ? (apRes.ResponseList as Record<string, unknown>[])
      : [];

    const ap2g = list.find(
      (item) => String(item.ChipIndex) === "0" && String(item.AccessPointIndex) === "0"
    );
    const ap5g = list.find(
      (item) => String(item.ChipIndex) === "1" && String(item.AccessPointIndex) === "0"
    );

    if (ap2g || ap5g) {
      return {
        band2g: {
          enabled: String(ap2g?.AccessPointSwitchStatus ?? "0") === "1",
          ssid: String(ap2g?.SSID ?? ""),
          password: b64Decode(String(ap2g?.Password ?? "")),
          hidden: String(ap2g?.ApBroadcastDisabled ?? "0") === "1",
          authMode: String(ap2g?.AuthMode ?? "WPA2PSK"),
        },
        band5g: {
          enabled: String(ap5g?.AccessPointSwitchStatus ?? "0") === "1",
          ssid: String(ap5g?.SSID ?? ""),
          password: b64Decode(String(ap5g?.Password ?? "")),
          hidden: String(ap5g?.ApBroadcastDisabled ?? "0") === "1",
          authMode: String(ap5g?.AuthMode ?? "WPA2PSK"),
        },
        coverageMode: "long",
      };
    }

    // Fallback for older ZTE firmwares
    const data = await this.goformGet({
      cmd: "m_ssid_enable,RadioOff,WPAPSK1_encode,m_WPAPSK1_encode,SSID1,AuthMode,HideSSID,m_SSID,m_AuthMode,m_HideSSID,wifi_coverage",
      multi_data: "1",
    });

    return {
      band2g: {
        enabled: String(data.RadioOff) !== "0",
        ssid: String(data.SSID1 ?? ""),
        password: b64Decode(String(data.WPAPSK1_encode ?? "")),
        hidden: String(data.HideSSID) === "1",
        authMode: String(data.AuthMode ?? "WPA2PSK"),
      },
      band5g: {
        enabled: String(data.m_ssid_enable) !== "0",
        ssid: String(data.m_SSID ?? ""),
        password: b64Decode(String(data.m_WPAPSK1_encode ?? "")),
        hidden: String(data.m_HideSSID) === "1",
        authMode: String(data.m_AuthMode ?? "WPA2PSK"),
      },
      coverageMode: String(data.wifi_coverage ?? "long"),
    };
  }

  public async getCalibrationRaw(): Promise<{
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
  }> {
    await this.ensureSession();
    const [covRes, autoOptRes, chipRes, flagsRes] = await Promise.all([
      this.goformGet({ cmd: "queryWiFiCoverage" }),
      this.goformGet({ cmd: "queryAutoOptimizeWiFiChannelStatus" }),
      this.goformGet({ cmd: "queryWiFiChipAdvancedInfo" }),
      this.goformGet({
        cmd: "upnpEnabled,DMZEnable,DMZIPAddress,RemoteManagement,WANPingFilter",
        multi_data: "1",
      }),
    ]);

    const chips = Array.isArray(chipRes.ResponseList)
      ? (chipRes.ResponseList as Record<string, unknown>[])
      : [];
    const c0 = chips.find((x) => String(x.ChipIndex) === "0") ?? {};
    const c1 = chips.find((x) => String(x.ChipIndex) === "1") ?? {};

    return {
      wifiCoverage: String(covRes.WiFiCoverage || "long_mode"),
      autoOptimizeChannel: String(autoOptRes.EnableOption === "1" ? "1" : "0"),
      upnpEnabled: String(flagsRes.upnpEnabled === "1" ? "1" : "0"),
      dmzEnabled: String(flagsRes.DMZEnable === "1" ? "1" : "0"),
      dmzIp: String(flagsRes.DMZIPAddress || ""),
      remoteManagement: String(flagsRes.RemoteManagement === "1" ? "1" : "0"),
      wanPingFilter: String(flagsRes.WANPingFilter === "1" ? "1" : "0"),
      chip0: {
        countryCode: String(c0.CountryCode || "NG"),
        channel: String(c0.Channel || "0"),
        bandWidth: String(c0.BandWidth || "0"),
        band: String(c0.Band || "b"),
        wirelessMode: String(c0.WirelessMode || "4"),
      },
      chip1: {
        countryCode: String(c1.CountryCode || "NG"),
        channel: String(c1.Channel || "0"),
        bandWidth: String(c1.BandWidth || "4"),
        band: String(c1.Band || "a"),
        wirelessMode: String(c1.WirelessMode || "6"),
      },
    };
  }

  public async setWifiCoverage(mode: string): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const res = await this.goformPost({
      goformId: "setWiFiCoverage",
      WiFiCoverage: mode,
    });
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async setAutoOptimizeChannel(enabled: boolean, runNow = false): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const res = await this.goformPost({
      goformId: "enableOptimizeWiFiChannelAutomatically",
      EnableOption: enabled ? "1" : "0",
    });
    if (enabled && runNow) {
      await this.goformPost({ goformId: "optimizeWiFiChannelManually" }).catch(() => {});
    }
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async setWifiChipBandwidth(params: {
    chipIndex: "0" | "1";
    countryCode: string;
    channel: string;
    bandWidth: string;
    band: string;
    wirelessMode: string;
  }): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const res = await this.goformPost({
      goformId: "setWiFiChipAdvancedInfo",
      ChipIndex: params.chipIndex,
      WirelessMode: params.wirelessMode,
      CountryCode: params.countryCode,
      Channel: params.channel,
      BandWidth: params.bandWidth,
      Band: params.band,
    });
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async setUpnp(enabled: boolean): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const res = await this.goformPost({
      goformId: "UPNP_SETTING",
      upnp_setting_option: enabled ? "1" : "0",
    });
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async setDmz(enabled: boolean, ipAddress = ""): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const payload: Record<string, string> = {
      goformId: "DMZ_SETTING",
      DMZEnabled: enabled ? "1" : "0",
    };
    if (enabled && ipAddress) payload.DMZIPAddress = ipAddress;
    const res = await this.goformPost(payload);
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async setSystemSecurity(remoteManagement: boolean, wanPingAllowed: boolean): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const r = remoteManagement ? "1" : "0";
    const p = wanPingAllowed ? "1" : "0";
    const res = await this.goformPost({
      goformId: "FW_SYS",
      remoteManagementEnabled: r,
      pingFrmWANFilterEnabled: p,
      RemoteManagement: r,
      WANPingFilter: p,
    });
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async reboot(): Promise<{ ok: boolean }> {
    await this.ensureSession();
    const res = await this.goformPost({ goformId: "REBOOT_DEVICE" });
    this.invalidateSession();
    return { ok: String(res.result ?? "") === "success" || Boolean(res) };
  }

  public async logout(): Promise<void> {
    if (!this.cookie) {
      this.invalidateSession();
      return;
    }
    try {
      await this.goformPost({ goformId: "LOGOUT" }, true, 3000);
    } catch {
      // Best-effort router logout
    } finally {
      this.invalidateSession();
    }
  }
}

export const iduClient = new IduClient();

// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { sha256Upper } from "../security/crypto.js";
import { getEncryptedSecret, getRouterHosts } from "../db/store.js";

const ANON_STOK = "00000000000000000000000000000000";
const RPC_MODULE = "web";

interface UbusRpcCall {
  jsonrpc: "2.0";
  id: number;
  method: "call";
  params: [string, string, string, Record<string, unknown>];
}

interface UbusRpcResponse {
  jsonrpc: string;
  id: number;
  result?: [number, Record<string, unknown>];
  error?: { code: number; message: string };
}

export interface OduPublicStatus {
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
}

export interface OduLiveStats {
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
}

export interface OduSmsMessage {
  id: string;
  sender: string;
  body: string;
  receivedAt: string;
  isUnread: boolean;
  tag: string;
  direction: "incoming" | "outgoing";
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toStr(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/**
 * Decodes ZTE's 4-hex-char UCS-2 big-endian SMS/USSD strings.
 */
export function decodeZteUcs2(raw: string): string {
  if (!raw) return "";
  // If string is not valid 4-char hex blocks, return as plain text
  if (raw.length % 4 !== 0 || !/^[0-9A-Fa-f]+$/.test(raw)) {
    return raw;
  }
  let out = "";
  for (let i = 0; i < raw.length; i += 4) {
    const code = parseInt(raw.slice(i, i + 4), 16);
    if (code === 0) continue;
    out += String.fromCharCode(code);
  }
  return out;
}

export function encodeZteUcs2(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    out += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  }
  return out;
}

function formatZteSmsTime(dateStr: string): string {
  // ZTE formats as "YY,MM,DD,HH,mm,ss,+TZ" or "26,12,01,13,55,42,+4"
  if (!dateStr) return "";
  const parts = dateStr.split(",");
  if (parts.length >= 6) {
    const yy = parts[0].padStart(2, "0");
    const year = yy.length === 2 ? `20${yy}` : yy;
    const mo = parts[1].padStart(2, "0");
    const dd = parts[2].padStart(2, "0");
    const hh = parts[3].padStart(2, "0");
    const mm = parts[4].padStart(2, "0");
    const ss = parts[5].padStart(2, "0");
    return `${year}-${mo}-${dd}T${hh}:${mm}:${ss}`;
  }
  return dateStr;
}

function getSmsTimeString(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const tzOffset = -Math.round(d.getTimezoneOffset() / 60);
  const sign = tzOffset >= 0 ? "+" : "-";
  return `${yy};${mo};${dd};${hh};${mm};${ss};${sign}${Math.abs(tzOffset)}`;
}

class OduClient {
  private stok: string | null = null;
  private cookie = "";
  private lastLoginAt = 0;
  private rpcId = 1;
  private loginPromise: Promise<string> | null = null;

  private getBaseUrl(): string {
    const { oduHost } = getRouterHosts();
    return `http://${oduHost}`;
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

  private buildCall(
    stok: string,
    mod: string,
    method: string,
    args: Record<string, unknown> = {}
  ): UbusRpcCall {
    return {
      jsonrpc: "2.0",
      id: this.rpcId++,
      method: "call",
      params: [stok, mod, method, args],
    };
  }

  private async rawUbus(
    calls: UbusRpcCall[],
    writeMode = false,
    timeoutMs = 7000
  ): Promise<UbusRpcResponse[]> {
    const first = calls[0];
    const tag =
      first.params[1] !== "uci"
        ? first.params[2]
        : String((first.params[3] as { config?: string }).config ?? "");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const baseUrl = this.getBaseUrl();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Z-Mode": writeMode && this.stok ? "1" : "0",
        "Z-Tag": tag,
        Referer: `${baseUrl}/`,
        Origin: baseUrl,
      };
      if (this.cookie) headers.Cookie = this.cookie;

      const res = await fetch(`${baseUrl}/ubus/?t=${Date.now()}`, {
        method: "POST",
        headers,
        body: JSON.stringify(calls),
        signal: controller.signal,
      });

      this.captureCookies(res);
      if (!res.ok) {
        throw new Error(`ODU HTTP ${res.status}`);
      }
      const data = (await res.json()) as UbusRpcResponse[];
      if (!Array.isArray(data)) {
        throw new Error("Unexpected ODU response format");
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  public invalidateSession(): void {
    this.stok = null;
    this.cookie = "";
    this.lastLoginAt = 0;
  }

  public async loginWithPassword(password: string): Promise<string> {
    const infoRes = await this.rawUbus([
      this.buildCall(ANON_STOK, "zwrt_web", "web_login_info", {}),
    ]);
    const info = infoRes[0]?.result?.[1];
    const salt = toStr(info?.zte_web_sault);
    if (!salt) {
      throw new Error("Could not retrieve ODU login salt");
    }

    const hashed = sha256Upper(sha256Upper(password) + salt);
    const loginRes = await this.rawUbus([
      this.buildCall(ANON_STOK, "zwrt_web", "web_login", { password: hashed }),
    ]);

    const body = loginRes[0]?.result?.[1];
    const resultCode = toStr(body?.result);
    const sessionToken = toStr(body?.ubus_rpc_session);

    if (resultCode !== "0" || !sessionToken) {
      if (resultCode === "3") {
        throw new Error("Incorrect outdoor unit password");
      }
      if (resultCode === "2") {
        throw new Error("Another session is active on the outdoor unit");
      }
      throw new Error(`Outdoor unit sign in failed (code ${resultCode || "unknown"})`);
    }

    this.stok = sessionToken;
    this.lastLoginAt = Date.now();
    return sessionToken;
  }

  private async ensureSession(): Promise<string> {
    // Re-use token if fresh (< 4 minutes old)
    if (this.stok && Date.now() - this.lastLoginAt < 230_000) {
      return this.stok;
    }
    if (this.loginPromise) return this.loginPromise;

    const password = getEncryptedSecret("odu_password");
    if (!password) {
      throw new Error("Outdoor unit password not saved in vault");
    }

    this.loginPromise = this.loginWithPassword(password).finally(() => {
      this.loginPromise = null;
    });
    return this.loginPromise;
  }

  private async authedUbus(
    buildCalls: (stok: string) => UbusRpcCall[],
    writeMode = false,
    timeoutMs = 8000
  ): Promise<UbusRpcResponse[]> {
    const stok = await this.ensureSession();
    const res = await this.rawUbus(buildCalls(stok), writeMode, timeoutMs);

    const expired = res.some(
      (r) => r.error?.code === -32002 || (r.result && r.result[0] === 6)
    );
    if (expired) {
      this.invalidateSession();
      const fresh = await this.ensureSession();
      return this.rawUbus(buildCalls(fresh), writeMode, timeoutMs);
    }
    return res;
  }

  public async getPublicStatus(): Promise<OduPublicStatus> {
    try {
      const res = await this.rawUbus([
        this.buildCall(ANON_STOK, "zwrt_router.api", "router_get_status_no_auth", {}),
        this.buildCall(ANON_STOK, "zwrt_zte_mdm.api", "get_sim_info_before", {}),
        this.buildCall(ANON_STOK, "zte_nwinfo_api", "nwinfo_get_netinfo", {}),
      ]);

      const router = res[0]?.result?.[1] ?? {};
      const sim = res[1]?.result?.[1] ?? {};
      const net = res[2]?.result?.[1] ?? {};

      const caBands: string[] = [];
      const ltecaStr = toStr(net.lteca);
      if (ltecaStr) {
        for (const seg of ltecaStr.split(";").filter(Boolean)) {
          const cols = seg.split(",");
          if (cols[1]) caBands.push(`B${cols[1].trim()}`);
        }
      }

      const nrBandRaw = toStr(net.nr5g_action_band || net.Z5g_band || net.nr_band);
      const lteBandRaw = toStr(net.lte_ca_pcell_band || net.wan_active_band || net.lte_band)
        .replace(/^LTE\s+BAND\s+/i, "")
        .trim();

      return {
        reachable: true,
        operator: toStr(net.network_provider_fullname || net.network_provider || "MTN Nigeria"),
        networkType: toStr(net.network_type || "Unknown"),
        wanMode: toStr(router.opms_wan_mode || ""),
        wanStatus: toStr(router.current_wan_status || ""),
        simState: toStr(sim.sim_states || sim.modem_main_state || ""),
        signalBars: toNum(net.signalbar) ?? 0,
        nr: {
          band: nrBandRaw ? nrBandRaw.toUpperCase() : null,
          bandwidthMhz: toNum(net.nr5g_bandwidth || net.nr5g_action_bandwidth || net.Z5g_bandwidth),
          rsrp: toNum(net.nr5g_rsrp ?? net.Z5g_rsrp),
          rsrq: toNum(net.nr5g_rsrq ?? net.Z5g_rsrq),
          sinr: toNum(net.nr5g_snr ?? net.Z5g_snr ?? net.nr5g_sinr),
          rssi: toNum(net.nr5g_rssi ?? net.Z5g_rssi),
          pci: toStr(net.nr5g_pci || net.Z5g_pci) || null,
        },
        lte: {
          band: lteBandRaw || null,
          bandwidthMhz: toNum(net.lte_ca_pcell_bandwidth || net.wan_active_bandwidth),
          rsrp: toNum(net.lte_rsrp),
          rsrq: toNum(net.lte_rsrq),
          sinr: toNum(net.lte_snr ?? net.lte_sinr),
          cellId: toStr(net.cell_id || net.lte_cell_id) || null,
          caBands,
        },
      };
    } catch (err) {
      return {
        reachable: false,
        operator: "Offline",
        networkType: "Offline",
        wanMode: "",
        wanStatus: "disconnected",
        simState: "",
        signalBars: 0,
        nr: { band: null, bandwidthMhz: null, rsrp: null, rsrq: null, sinr: null, rssi: null, pci: null },
        lte: { band: null, bandwidthMhz: null, rsrp: null, rsrq: null, sinr: null, cellId: null, caBands: [] },
        error: err instanceof Error ? err.message : "Outdoor unit unreachable",
      };
    }
  }

  public async getLiveStats(): Promise<OduLiveStats> {
    if (!getEncryptedSecret("odu_password")) {
      return {
        authenticated: false,
        rxSpeedBps: 0,
        txSpeedBps: 0,
        sessionUptimeSec: 0,
        monthRxBytes: 0,
        monthTxBytes: 0,
        monthTotalBytes: 0,
        monthTimeSec: 0,
        unreadSmsCount: 0,
        imei: "",
        imsi: "",
        firmware: "",
        modelName: "G5FA",
        wanIpv4: "",
        error: "Password not configured",
      };
    }

    try {
      const res = await this.authedUbus((stok) => [
        this.buildCall(stok, "zwrt_data", "get_wwandst", {
          source_module: RPC_MODULE,
          cid: 1,
          type: 4,
        }),
        this.buildCall(stok, "zwrt_wms", "zwrt_wms_get_wms_capacity", {}),
        this.buildCall(stok, "zwrt_zte_mdm.api", "get_sim_info", {}),
        this.buildCall(stok, "zwrt_data", "get_wwaniface", {
          source_module: RPC_MODULE,
          cid: 1,
          connect_status: "",
        }),
        this.buildCall(stok, "uci", "get", { config: "zwrt_zte_mdm", section: "device_info" }),
        this.buildCall(stok, "uci", "get", { config: "zwrt_common_info", section: "common_config" }),
      ]);

      const traffic = res[0]?.result?.[1] ?? {};
      const smsCap = res[1]?.result?.[1] ?? {};
      const simInfo = res[2]?.result?.[1] ?? {};
      const wwan = res[3]?.result?.[1] ?? {};
      const devInfo = (res[4]?.result?.[1]?.values as Record<string, unknown> | undefined) ?? {};
      const common = (res[5]?.result?.[1]?.values as Record<string, unknown> | undefined) ?? {};

      const monthRxBytes = toNum(traffic.month_rx_bytes) ?? 0;
      const monthTxBytes = toNum(traffic.month_tx_bytes) ?? 0;

      return {
        authenticated: true,
        rxSpeedBps: toNum(traffic.real_rx_speed) ?? 0,
        txSpeedBps: toNum(traffic.real_tx_speed) ?? 0,
        sessionUptimeSec: toNum(traffic.real_time) ?? 0,
        monthRxBytes,
        monthTxBytes,
        monthTotalBytes: monthRxBytes + monthTxBytes,
        monthTimeSec: toNum(traffic.month_time) ?? 0,
        unreadSmsCount: (toNum(smsCap.sms_dev_unread_num) ?? 0) + (toNum(smsCap.sms_sim_unread_num) ?? 0),
        imei: toStr(devInfo.imei),
        imsi: toStr(simInfo.imsi || simInfo.sim_imsi),
        firmware: toStr(common.wa_inner_version),
        modelName: toStr(common.device_market_name || common.model_name || "G5FA"),
        wanIpv4: toStr(wwan.ipv4_address),
      };
    } catch (err) {
      return {
        authenticated: false,
        rxSpeedBps: 0,
        txSpeedBps: 0,
        sessionUptimeSec: 0,
        monthRxBytes: 0,
        monthTxBytes: 0,
        monthTotalBytes: 0,
        monthTimeSec: 0,
        unreadSmsCount: 0,
        imei: "",
        imsi: "",
        firmware: "",
        modelName: "G5FA",
        wanIpv4: "",
        error: err instanceof Error ? err.message : "Failed to read outdoor unit stats",
      };
    }
  }

  public async getSmsMessages(): Promise<OduSmsMessage[]> {
    const res = await this.authedUbus((stok) => [
      this.buildCall(stok, "zwrt_wms", "zte_libwms_get_sms_data", {
        page: 0,
        data_per_page: 100,
        mem_store: 1,
        tags: 10,
        order_by: "order by id desc",
      }),
    ]);

    const body = res[0]?.result?.[1];
    const rawList = Array.isArray(body?.messages) ? (body.messages as Record<string, unknown>[]) : [];

    const dedup = new Map<string, OduSmsMessage>();
    for (const m of rawList) {
      const id = toStr(m.id);
      if (!id) continue;
      const content = decodeZteUcs2(toStr(m.content));
      const tag = toStr(m.tag);
      const item: OduSmsMessage = {
        id,
        sender: toStr(m.number),
        body: content,
        receivedAt: formatZteSmsTime(toStr(m.date)),
        isUnread: tag === "1",
        tag,
        direction: tag === "2" || tag === "3" ? "outgoing" : "incoming",
      };
      const prev = dedup.get(id);
      if (!prev || item.body.length > prev.body.length) {
        dedup.set(id, item);
      }
    }

    return Array.from(dedup.values()).sort((a, b) => Number(b.id) - Number(a.id));
  }

  public async sendSms(number: string, message: string): Promise<{ ok: boolean; error?: string }> {
    const isAscii = /^[\x00-\x7F]*$/.test(message);
    const encodeType = isAscii ? "GSM7_default" : "UNICODE";
    const encodedBody = encodeZteUcs2(message);

    const res = await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zwrt_wms", "zte_libwms_send_sms", {
          number,
          sms_time: getSmsTimeString(),
          message_body: encodedBody,
          id: "-1",
          encode_type: encodeType,
        }),
      ],
      true
    );

    if (res[0]?.error || (res[0]?.result && res[0].result[0] !== 0)) {
      return { ok: false, error: "Outdoor unit rejected SMS request" };
    }

    // Poll send status for up to 12 seconds
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const statusRes = await this.authedUbus((stok) => [
        this.buildCall(stok, "zwrt_wms", "zwrt_wms_get_cmd_status", { sms_cmd: 4 }),
      ]);
      const st = statusRes[0]?.result?.[1];
      const result = toStr(st?.sms_cmd_status_result);
      if (result === "3") return { ok: true };
      if (result === "2") return { ok: false, error: "Network failed to deliver SMS" };
    }
    return { ok: true };
  }

  public async markSmsRead(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zwrt_wms", "zwrt_wms_modify_tag", {
          id: `${ids.join(";")};`,
          tag: 0,
        }),
      ],
      true
    );
  }

  public async deleteSms(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zwrt_wms", "zwrt_wms_delete_sms", {
          id: `${ids.join(";")};`,
        }),
      ],
      true
    );
  }

  public async sendUssd(code: string): Promise<{ ok: boolean; reply: string; rawFlag?: string }> {
    const res = await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zwrt_ussd", "libzte_ussd_web_process", {
          operator: "ussd_send",
          ussd_data: code,
        }),
      ],
      true,
      12_000
    );

    if (res[0]?.error || (res[0]?.result && res[0].result[0] !== 0)) {
      return { ok: false, reply: "Outdoor unit could not start USSD request" };
    }

    const flagErrors: Record<string, string> = {
      "1": "No cellular service available for USSD right now.",
      "2": "Network ended the USSD session.",
      "3": "USSD request timed out.",
      "4": "USSD request timed out.",
      unknown: "USSD request timed out.",
      "10": "Network asked to retry the USSD request.",
      "41": "Operation not supported by the network.",
      "99": "USSD code is not supported.",
    };

    // Poll zwrt_ussd UCI config until ussd_write_flag transitions out of processing ("15")
    for (let attempt = 0; attempt < 22; attempt++) {
      await new Promise((r) => setTimeout(r, 900));
      const pollRes = await this.authedUbus((stok) => [
        this.buildCall(stok, "uci", "get", { config: "zwrt_ussd", section: "config" }),
      ]);
      const vals = (pollRes[0]?.result?.[1]?.values as Record<string, unknown> | undefined) ?? {};
      const flag = toStr(vals.ussd_write_flag);
      const rawData = toStr(
        vals.ussd_content || vals.ussd_data_info || vals.ussd_data || vals.ussd_response
      );

      if (flag && flag !== "15" && flag !== "0") {
        if (flag in flagErrors) {
          return { ok: false, reply: flagErrors[flag], rawFlag: flag };
        }
        const decoded = decodeZteUcs2(rawData).trim();
        // Cancel interactive menu cleanly so next USSD works immediately
        if ((flag === "16" || flag === "17") && toStr(vals.ussd_action) !== "0") {
          this.cancelUssd().catch(() => {});
        }
        return {
          ok: flag === "16" || flag === "17" || flag === "13" || Boolean(decoded),
          reply: decoded || `Network returned status ${flag}. Check your Messages tab if MTN replied by SMS.`,
          rawFlag: flag,
        };
      }
    }

    return {
      ok: false,
      reply: "USSD request timed out. Check Messages to see if MTN sent an SMS reply.",
    };
  }

  public async cancelUssd(): Promise<void> {
    await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zwrt_ussd", "libzte_ussd_web_process", {
          operator: "ussd_cancel",
        }),
      ],
      true
    );
  }

  public async getNetworkSelection(): Promise<{ netSelect: string; netSelectMode: string }> {
    const res = await this.authedUbus((stok) => [
      this.buildCall(stok, "zte_nwinfo_api", "nwinfo_get_netinfo", {}),
    ]);
    const net = res[0]?.result?.[1] ?? {};
    return {
      netSelect: toStr(net.net_select || "NETWORK_auto"),
      netSelectMode: toStr(net.net_select_mode || "auto_select"),
    };
  }

  public async setNetworkSelection(netSelect: string): Promise<{ ok: boolean }> {
    const res = await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zte_nwinfo_api", "nwinfo_set_netselect", {
          net_select: netSelect,
        }),
      ],
      true,
      10_000
    );
    return { ok: !res[0]?.error && (!res[0]?.result || res[0].result[0] === 0) };
  }

  public async reboot(): Promise<{ ok: boolean }> {
    const res = await this.authedUbus(
      (stok) => [
        this.buildCall(stok, "zwrt_mc.device.manager", "device_reboot", {
          moduleName: RPC_MODULE,
        }),
      ],
      true
    );
    this.invalidateSession();
    return { ok: !res[0]?.error };
  }

  public async logout(): Promise<void> {
    if (!this.stok) {
      this.invalidateSession();
      return;
    }
    try {
      await this.rawUbus(
        [this.buildCall(this.stok, "zwrt_web", "web_logout", {})],
        true,
        3000
      );
    } catch {
      // Best-effort router logout
    } finally {
      this.invalidateSession();
    }
  }
}

export const oduClient = new OduClient();

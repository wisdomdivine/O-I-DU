// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { LockPasswordIcon, Logout01Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { api, type AuthStatus, type OverviewResponse, type PlanConfig } from "./lib/api";
import { DevicesPanel } from "./components/DevicesPanel";
import { OverviewSection, type SpeedSample } from "./components/OverviewSection";
import { SettingsPanel } from "./components/SettingsPanel";
import { SetupVaultView } from "./components/SetupVaultView";
import { SmsPanel } from "./components/SmsPanel";
import { ConfirmModal } from "./components/ui/ConfirmModal";
import { MtnLogo } from "./components/ui/MtnLogo";
import { UnlockView } from "./components/UnlockView";
import { UssdPanel } from "./components/UssdPanel";

type TabKey = "overview" | "messages" | "balance" | "devices" | "settings";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "messages", label: "Messages" },
  { key: "balance", label: "Balance" },
  { key: "devices", label: "Devices" },
  { key: "settings", label: "Settings" },
];

interface StreamTickPayload {
  ts: number;
  oduPublic: OverviewResponse["odu"]["public"];
  oduStats: OverviewResponse["odu"]["stats"];
  iduStatus: OverviewResponse["idu"]["status"] | null;
}

export default function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [speedHistory, setSpeedHistory] = useState<SpeedSample[]>([]);
  const [streamLive, setStreamLive] = useState(false);
  const [tab, setTab] = useState<TabKey>("overview");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [bootError, setBootError] = useState("");
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const fetchAuth = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuth(status);
      setBootError("");
      return status;
    } catch (err) {
      setBootError(err instanceof Error ? err.message : "Local server is unreachable");
      return null;
    }
  }, []);

  const fetchOverview = useCallback(
    async (quiet = false) => {
      if (!quiet) setRefreshing(true);
      try {
        const data = await api.getOverview();
        setOverview(data);
        setRefreshKey((k) => k + 1);
      } catch (err) {
        if (err && typeof err === "object" && "locked" in err && (err as { locked?: boolean }).locked) {
          await fetchAuth();
        }
      } finally {
        if (!quiet) setRefreshing(false);
      }
    },
    [fetchAuth]
  );

  useEffect(() => {
    void fetchAuth().then((st) => {
      if (st?.unlocked && st.vaultReady) {
        void fetchOverview();
      }
    });
  }, [fetchAuth, fetchOverview]);

  // Real-time SSE stream: updates speeds, monthly data, 5G signal, uptime, and connected counts every 2s
  useEffect(() => {
    const canStream = Boolean(auth?.unlocked && auth.vaultReady);
    if (!canStream) {
      setStreamLive(false);
      return;
    }

    let es: EventSource | null = null;
    let trendTick = 0;

    function connect() {
      if (document.visibilityState === "hidden") return;
      es = new EventSource("/api/stream");
      es.onopen = () => setStreamLive(true);
      es.onerror = () => setStreamLive(false);
      es.addEventListener("tick", (event) => {
        try {
          const payload = JSON.parse((event as MessageEvent).data) as StreamTickPayload;
          setStreamLive(true);
          setOverview((prev) => {
            if (!prev) return prev;
            const nextSignalHistory =
              payload.oduPublic.reachable && prev.signalHistory
                ? [
                    ...prev.signalHistory.slice(-35),
                    {
                      ts: payload.ts,
                      networkType: payload.oduPublic.networkType,
                      signalBars: payload.oduPublic.signalBars,
                      nrRsrp: payload.oduPublic.nr.rsrp,
                      nrSinr: payload.oduPublic.nr.sinr,
                      lteRsrp: payload.oduPublic.lte.rsrp,
                    },
                  ]
                : prev.signalHistory;

            return {
              ...prev,
              fetchedAt: payload.ts,
              odu: {
                ...prev.odu,
                public: payload.oduPublic,
                stats: payload.oduStats,
              },
              idu: {
                ...prev.idu,
                status: payload.iduStatus ?? prev.idu.status,
              },
              signalHistory: nextSignalHistory,
            };
          });

          setSpeedHistory((prev) => [
            ...prev.slice(-29),
            {
              rxBps: payload.oduStats.rxSpeedBps,
              txBps: payload.oduStats.txSpeedBps,
            },
          ]);

          // Refresh SQLite trend buckets every ~30 seconds (15 ticks)
          trendTick += 1;
          if (trendTick % 15 === 0) {
            setRefreshKey((k) => k + 1);
          }
        } catch {
          // Ignore malformed frame
        }
      });
    }

    function disconnect() {
      if (es) {
        es.close();
        es = null;
      }
      setStreamLive(false);
    }

    function handleVisibility() {
      if (document.visibilityState === "hidden") {
        disconnect();
      } else {
        connect();
      }
    }

    connect();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      disconnect();
    };
  }, [auth?.unlocked, auth?.vaultReady]);

  async function handleLock() {
    await api.lock();
    setOverview(null);
    setSpeedHistory([]);
    await fetchAuth();
  }

  async function handleLogoutConfirm() {
    setLoggingOut(true);
    try {
      await api.logout();
      setLogoutModalOpen(false);
      setOverview(null);
      setSpeedHistory([]);
      setTab("overview");
      await fetchAuth();
    } finally {
      setLoggingOut(false);
    }
  }

  function handlePlanUpdated(plan: PlanConfig) {
    setOverview((prev) => (prev ? { ...prev, plan } : prev));
  }

  if (bootError && !auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6">
        <div className="max-w-md space-y-5 text-center">
          <div className="flex justify-center">
            <MtnLogo size="lg" />
          </div>
          <h1 className="text-2xl font-semibold text-[#0A0A0A]">Starting local service</h1>
          <p className="text-sm text-[#6B6B66]">{bootError}</p>
          <button
            type="button"
            onClick={() => void fetchAuth()}
            className="rounded-full bg-[#FFCC00] px-6 py-3 text-sm font-semibold text-[#0A0A0A]"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ repeat: Infinity, duration: 1.4 }}
        >
          <MtnLogo size="lg" />
        </motion.div>
      </div>
    );
  }

  if (auth.lockEnabled && !auth.unlocked) {
    return (
      <UnlockView
        onUnlocked={() => {
          void fetchAuth().then(() => fetchOverview());
        }}
      />
    );
  }

  if (!auth.vaultReady) {
    return (
      <SetupVaultView
        authStatus={auth}
        onComplete={() => {
          void fetchAuth().then(() => fetchOverview());
        }}
      />
    );
  }

  const unreadSms = overview?.odu.stats.unreadSmsCount ?? 0;

  return (
    <div className="min-h-screen bg-white text-[#0A0A0A]">
      {/* Wide airy sticky header */}
      <header className="sticky top-0 z-30 border-b border-[#ECECE8] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-3">
            <MtnLogo size="md" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold tracking-[-0.04em] text-[#0A0A0A]">
                  O-I-DU
                </span>
                {streamLive ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F8F6] px-2.5 py-0.5 text-[11px] font-medium text-[#6B6B66]">
                    <motion.span
                      animate={{ opacity: [0.35, 1, 0.35] }}
                      transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                      className="h-1.5 w-1.5 rounded-full bg-[#16A34A]"
                    />
                    Live
                  </span>
                ) : null}
              </div>
              <div className="hidden text-xs text-[#6B6B66] sm:block">Home 5G hub</div>
            </div>
          </div>

          {/* Desktop centered pill navigation */}
          <nav className="hidden items-center gap-1 rounded-full bg-[#F8F8F6] p-1 md:flex">
            {TABS.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`relative rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                    active ? "text-[#0A0A0A]" : "text-[#6B6B66] hover:text-[#0A0A0A]"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="activeNavPill"
                      transition={{ type: "spring", stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-[#FFCC00]"
                    />
                  ) : null}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    {item.label}
                    {item.key === "messages" && unreadSms > 0 ? (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0A0A0A] px-1 text-[10px] font-semibold text-white">
                        {unreadSms}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => void fetchOverview()}
              disabled={refreshing}
              title="Refresh now"
              aria-label="Refresh now"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#ECECE8] bg-white text-[#0A0A0A] transition-colors hover:border-[#0A0A0A]"
            >
              <motion.span
                animate={refreshing ? { rotate: 360 } : { rotate: 0 }}
                transition={refreshing ? { repeat: Infinity, duration: 0.85, ease: "linear" } : {}}
                className="inline-flex"
              >
                <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.8} />
              </motion.span>
            </motion.button>

            {auth.lockEnabled ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => void handleLock()}
                title="Lock dashboard"
                aria-label="Lock dashboard"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#ECECE8] bg-white text-[#0A0A0A] transition-colors hover:border-[#0A0A0A]"
              >
                <HugeiconsIcon icon={LockPasswordIcon} size={16} strokeWidth={1.8} />
              </motion.button>
            ) : null}

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setLogoutModalOpen(true)}
              aria-label="Log out"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[#ECECE8] bg-white px-3 text-xs font-semibold text-[#0A0A0A] transition-colors hover:border-[#0A0A0A] sm:px-4"
            >
              <HugeiconsIcon icon={Logout01Icon} size={15} strokeWidth={1.8} />
              <span className="hidden sm:inline">Log out</span>
            </motion.button>
          </div>
        </div>
      </header>

      {/* Wide spacious content canvas (extra bottom padding on mobile for bottom nav) */}
      <main className="mx-auto max-w-[1380px] px-4 pt-8 pb-28 sm:px-6 sm:pt-12 md:pb-12">
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {tab === "overview" ? (
              overview ? (
                <OverviewSection
                  overview={overview}
                  speedHistory={speedHistory}
                  refreshKey={refreshKey}
                  onPlanUpdated={handlePlanUpdated}
                  onOpenVault={() => setTab("settings")}
                  onOpenMessages={() => setTab("messages")}
                />
              ) : (
                <div className="grid grid-cols-2 gap-5 lg:grid-cols-5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <div
                      key={n}
                      className="h-36 animate-pulse rounded-3xl border border-[#ECECE8] bg-[#F8F8F6]"
                    />
                  ))}
                </div>
              )
            ) : tab === "messages" ? (
              <SmsPanel onOpenVault={() => setTab("settings")} />
            ) : tab === "balance" ? (
              <UssdPanel onOpenVault={() => setTab("settings")} />
            ) : tab === "devices" ? (
              <DevicesPanel onOpenVault={() => setTab("settings")} />
            ) : (
              <SettingsPanel
                authStatus={auth}
                onVaultChanged={() => {
                  void fetchAuth().then(() => fetchOverview());
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Mobile bottom pill navigation */}
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ECECE8] bg-white/95 px-3 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
      >
        <div className="no-scrollbar mx-auto w-fit max-w-full overflow-x-auto overscroll-x-contain rounded-full bg-[#F8F8F6] p-1">
          <div className="flex flex-nowrap items-center gap-1">
            {TABS.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={(e) => {
                    setTab(item.key);
                    e.currentTarget.scrollIntoView({
                      behavior: "smooth",
                      block: "nearest",
                      inline: "center",
                    });
                  }}
                  className={`relative shrink-0 whitespace-nowrap rounded-full px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    active ? "text-[#0A0A0A]" : "text-[#6B6B66]"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="activeMobileNavPill"
                      transition={{ type: "spring", stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-[#FFCC00]"
                    />
                  ) : null}
                  <span className="relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                    {item.label}
                    {item.key === "messages" && unreadSms > 0 ? (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0A0A0A] px-1 text-[10px] font-semibold text-white">
                        {unreadSms}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <ConfirmModal
        open={logoutModalOpen}
        title="Log out of both routers?"
        description="This signs out of your indoor and outdoor routers and clears their saved passwords from your local vault. Your usage history, plan dates, and device names stay saved."
        confirmLabel="Log out"
        destructive
        busy={loggingOut}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleLogoutConfirm}
      />
    </div>
  );
}

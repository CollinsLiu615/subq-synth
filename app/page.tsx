"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, MessageSquare, ScrollText, X } from "lucide-react";
import { GlassCard } from "@/components/Glass";
import { ChatPanel } from "@/components/ChatPanel";
import { CommandPalette } from "@/components/CommandPalette";
import { FileDetailDrawer } from "@/components/FileDetailDrawer";
import { IngestPanel } from "@/components/IngestPanel";
import { ReportPanel } from "@/components/ReportPanel";
import { SettingsDialog, type SettingsTab } from "@/components/SettingsDialog";
import { Splash } from "@/components/Splash";
import { TopBar } from "@/components/TopBar";
import { UsageBar } from "@/components/UsageBar";
import { WorkspaceRail } from "@/components/WorkspaceRail";
import { initPreferences } from "@/lib/preferences";
import { initVersionWatch } from "@/lib/version";
import { initTabLock } from "@/lib/tab-lock";
import { useSynthStore } from "@/lib/store";
import { bootWorkspaces, initWorkspaceAutosave } from "@/lib/workspaces";
import { useI18n } from "@/lib/use-i18n";
import { cn } from "@/lib/cn";

type Tab = "report" | "chat";

/** Never let a stuck IndexedDB connection keep the app on the boot skeleton. */
const BOOT_TIMEOUT_MS = 4000;

export default function Page() {
  const [mounted, setMounted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("subq");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("chat");

  const context = useSynthStore((s) => s.context);
  const fileDetailPath = useSynthStore((s) => s.fileDetailPath);
  const fileDetailLine = useSynthStore((s) => s.fileDetailLine);
  const report = useSynthStore((s) => s.report);
  const messages = useSynthStore((s) => s.messages);
  const error = useSynthStore((s) => s.error);
  const setError = useSynthStore((s) => s.setError);
  const sidebarOpen = useSynthStore((s) => s.sidebarOpen);
  const toggleSidebar = useSynthStore((s) => s.toggleSidebar);
  const ingestOpen = useSynthStore((s) => s.ingestOpen);
  const toggleIngest = useSynthStore((s) => s.toggleIngest);
  const loadingWorkspace = useSynthStore((s) => s.loadingWorkspace);
  const outdated = useSynthStore((s) => s.outdated);
  const otherTabOpen = useSynthStore((s) => s.otherTabOpen);
  const { t } = useI18n();

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopAutosave: (() => void) | undefined;
    let stopVersionWatch: (() => void) | undefined;
    let stopTabLock: (() => void) | undefined;

    void (async () => {
      try {
        await Promise.race([
          (async () => {
            await useSynthStore.persist.rehydrate();
            initPreferences();
            // Narrow screens start with both drawers closed.
            if (window.matchMedia("(max-width: 1023px)").matches) {
              useSynthStore.setState({ sidebarOpen: false, ingestOpen: false });
            }
            await bootWorkspaces();
          })(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, BOOT_TIMEOUT_MS);
          }),
        ]);
      } catch (bootError) {
        console.error("Session restore failed", bootError);
      } finally {
        if (timer) clearTimeout(timer);
        if (!cancelled) {
          stopAutosave = initWorkspaceAutosave();
          stopVersionWatch = initVersionWatch();
          stopTabLock = initTabLock((open) =>
            useSynthStore.getState().setOtherTabOpen(open),
          );
          setMounted(true);
          if (!useSynthStore.getState().apiKey) setSettingsOpen(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      stopAutosave?.();
      stopVersionWatch?.();
      stopTabLock?.();
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const onKey = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;
      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
      }
      if (event.key.toLowerCase() === "j") {
        event.preventDefault();
        toggleIngest();
      }
      if (event.key === ",") {
        event.preventDefault();
        setSettingsTab("subq");
        setSettingsOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mounted, toggleSidebar, toggleIngest]);

  const tabs: { value: Tab; label: string; icon: typeof ScrollText; badge?: string }[] = [
    { value: "report", label: t("report.tab"), icon: ScrollText, badge: report ? "•" : undefined },
    {
      value: "chat",
      label: t("chat.tab"),
      icon: MessageSquare,
      badge: messages.length ? String(messages.length) : undefined,
    },
  ];

  return (
    <>
      {!mounted ? (
        <BootSkeleton />
      ) : (
        <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
          <TopBar
            onOpenSettings={() => {
              setSettingsTab("subq");
              setSettingsOpen(true);
            }}
            onOpenCommand={() => setPaletteOpen(true)}
          />

          {otherTabOpen ? (
            <div
              role="status"
              className="banner-in flex items-center gap-2 border-b border-[var(--warn)]/25 bg-[var(--warn)]/10 px-4 py-2 text-xs text-[var(--warn)] md:px-6"
            >
              {t("app.otherTab")}
            </div>
          ) : null}

          {outdated ? (
            <div role="alert" className="banner-in flex items-center gap-2 border-b border-[var(--warn)]/25 bg-[var(--warn)]/10 px-4 py-2 text-xs text-[var(--warn)] md:px-6">
              <span className="flex-1">{t("app.outdated")}</span>
              <button
                onClick={() => window.location.reload()}
                className="border border-[var(--warn)]/40 px-2 py-0.5 text-[11px] transition hover:bg-[var(--warn)]/15"
              >
                {t("app.reload")}
              </button>
            </div>
          ) : null}

          {error ? (
            <div role="alert" className="banner-in flex items-start gap-2 border-b border-[var(--danger)]/25 bg-[var(--danger)]/10 px-4 py-2 text-xs text-[var(--danger)] md:px-6">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="flex-1 leading-relaxed">{error}</span>
              <button
                onClick={() => setError(null)}
                className="rounded p-0.5 opacity-70 hover:opacity-100"
                aria-label={t("common.dismiss")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1">
            {sidebarOpen ? (
              <>
                <div
                  className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
                  onClick={toggleSidebar}
                  aria-hidden="true"
                />
                <div className="rail-in fixed inset-y-0 left-0 z-40 w-[250px] lg:static lg:z-auto lg:w-[232px]">
                  <WorkspaceRail />
                </div>
              </>
            ) : null}

            <main className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:p-4 lg:flex-row">
              <section className="flex min-h-[540px] min-w-0 flex-1 flex-col gap-3 lg:min-h-0">
                <GlassCard className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <div className="flex items-center gap-1 border-b border-[var(--line)] px-3 py-2">
                    {tabs.map(({ value, label, icon: Icon, badge }) => (
                      <button
                        key={value}
                        onClick={() => setTab(value)}
                        className={cn(
                          "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition",
                          tab === value
                            ? "bg-[var(--panel-2)] text-[var(--ink)]"
                            : "text-[var(--faint)] hover:text-[var(--ink)]",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                        {badge ? (
                          <span className="rounded-full bg-[var(--accent)]/15 px-1.5 text-[11px] text-[var(--accent)]">
                            {badge}
                          </span>
                        ) : null}
                      </button>
                    ))}
                    <span
                      className={cn(
                        "ml-auto flex items-center gap-1.5 font-mono text-[12px]",
                        context ? "text-[var(--ok)]" : "text-[var(--faint)]",
                      )}
                    >
                      {loadingWorkspace ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            context
                              ? "bg-[var(--ok)] shadow-[0_0_8px_var(--ok)]"
                              : "bg-[var(--faint)]",
                          )}
                        />
                      )}
                      {context ? t("status.contextReady") : t("status.noContext")}
                    </span>
                  </div>

                  <div key={tab} className="view-in min-h-0 flex-1">
                    {tab === "report" ? (
                      <ReportPanel />
                    ) : (
                      <ChatPanel
                        onManageModels={() => {
                          setSettingsTab("models");
                          setSettingsOpen(true);
                        }}
                      />
                    )}
                  </div>
                </GlassCard>

                <UsageBar />
              </section>

              {ingestOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
                    onClick={toggleIngest}
                    aria-hidden="true"
                  />
                  <aside className="rail-in-right fixed inset-y-0 right-0 z-40 w-[330px] max-w-[88vw] overflow-y-auto border-l border-[var(--line)] bg-[var(--bg)] p-3 lg:static lg:z-auto lg:w-[356px] lg:shrink-0 lg:overflow-y-auto lg:border-l-0 lg:bg-transparent lg:p-0 lg:pl-1">
                    <IngestPanel onSynthesized={() => setTab("report")} />
                  </aside>
                </>
              ) : null}
            </main>
          </div>

          {paletteOpen ? (
            <CommandPalette
              onClose={() => setPaletteOpen(false)}
              onOpenSettings={(nextTab) => {
                setSettingsTab(nextTab);
                setSettingsOpen(true);
              }}
            />
          ) : null}
          <FileDetailDrawer key={`${fileDetailPath ?? "closed"}:${fileDetailLine ?? ""}`} />
          {settingsOpen ? (
            <SettingsDialog
              open
              onClose={() => setSettingsOpen(false)}
              tab={settingsTab}
              onTabChange={setSettingsTab}
            />
          ) : null}
        </div>
      )}
      <Splash ready={mounted} />
    </>
  );
}

function BootSkeleton() {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 animate-pulse rounded-xl bg-[var(--panel-2)]" />
          <div className="space-y-1.5">
            <div className="h-3 w-32 animate-pulse rounded bg-[var(--panel-2)]" />
            <div className="h-2 w-48 animate-pulse rounded bg-[var(--panel-2)]/60" />
          </div>
        </div>
        <div className="h-8 w-40 animate-pulse rounded-xl bg-[var(--panel-2)]/60" />
      </div>
      <div className="grid flex-1 gap-3 p-3 md:p-4 lg:grid-cols-[232px_1fr_356px]">
        <div className="hidden animate-pulse rounded-2xl bg-[var(--panel-2)]/50 lg:block" />
        <div className="space-y-3">
          <div className="h-[70vh] animate-pulse rounded-2xl bg-[var(--panel-2)]/50" />
          <div className="h-12 animate-pulse rounded-2xl bg-[var(--panel-2)]/40" />
        </div>
        <div className="hidden space-y-3 lg:block">
          <div className="h-80 animate-pulse rounded-2xl bg-[var(--panel-2)]/50" />
          <div className="h-40 animate-pulse rounded-2xl bg-[var(--panel-2)]/40" />
        </div>
      </div>
    </div>
  );
}

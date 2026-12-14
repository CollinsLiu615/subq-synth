"use client";

import { useState } from "react";
import {
  Check,
  Database,
  Languages,
  Palette,
  PanelLeft,
  PanelRight,
  Search,
  Settings2,
} from "lucide-react";
import { GlassButton } from "./Glass";
import { Logo } from "./Logo";
import { useSynthStore } from "@/lib/store";
import { THEME_IDS, type ThemeId } from "@/lib/types";
import { useI18n } from "@/lib/use-i18n";
import { applyLanguage, applyTheme } from "@/lib/preferences";
import { themeLabelKey } from "@/lib/i18n";
import { contextWindowOf } from "@/lib/models";
import { formatPercent, formatTokens } from "@/lib/usage";
import { cn } from "@/lib/cn";
import { useEscape } from "@/lib/use-escape";

const THEME_SWATCHES: Record<ThemeId, string[]> = {
  "deep-space": ["#04060c", "#67e8f9", "#a78bfa"],
  paper: ["#f4f1ea", "#0b7a8c", "#6d4fc4"],
  "violet-hour": ["#0b0614", "#c4b5fd", "#67e8f9"],
};

export function TopBar({
  onOpenSettings,
  onOpenCommand,
}: {
  onOpenSettings: () => void;
  onOpenCommand: () => void;
}) {
  const contextMeta = useSynthStore((s) => s.contextMeta);
  const apiKey = useSynthStore((s) => s.apiKey);
  const theme = useSynthStore((s) => s.theme);
  const setTheme = useSynthStore((s) => s.setTheme);
  const setLanguage = useSynthStore((s) => s.setLanguage);
  const toggleSidebar = useSynthStore((s) => s.toggleSidebar);
  const ingestOpen = useSynthStore((s) => s.ingestOpen);
  const toggleIngest = useSynthStore((s) => s.toggleIngest);
  const customModels = useSynthStore((s) => s.customModels);
  const activeModelId = useSynthStore((s) => s.activeModelId);
  const activeName = useSynthStore(
    (s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.name,
  );
  const { t, locale } = useI18n();
  const [themeMenu, setThemeMenu] = useState(false);
  useEscape(themeMenu, () => setThemeMenu(false));

  const window = contextWindowOf(customModels, activeModelId);
  const budget = contextMeta ? contextMeta.estimatedTokens / window : 0;

  return (
    <header className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-2.5 md:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <GlassButton
          size="icon"
          variant="ghost"
          onClick={toggleSidebar}
          title={t("topbar.toggleRail")}
          aria-label={t("topbar.toggleRail")}
        >
          <PanelLeft className="h-4 w-4" />
        </GlassButton>

        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ink)] text-[var(--bg)]">
          <Logo className="h-5 w-5" />
        </div>

        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="shrink-0 text-[14px] font-semibold tracking-tight text-[var(--ink)]">
              SubQ Synth
            </h1>
            <span className="hidden rounded-full border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted)] sm:inline">
              savant-1.4
            </span>
          </div>
          <div className="flex items-center gap-1 text-[12px] text-[var(--faint)]">
            <span className="max-w-[200px] truncate">{activeName ?? "…"}</span>
            <span className="hidden md:inline">· {t("topbar.tagline")}</span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="mr-1 hidden items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--muted)] xl:flex">
          <Database className="h-3 w-3 text-[var(--accent)]" />
          <span>
            {contextMeta ? formatTokens(contextMeta.estimatedTokens) : "0"} /{" "}
            {formatTokens(window)}
          </span>
          <span className="h-3 w-px bg-[var(--line)]" />
          <span className={budget > 0.9 ? "text-[var(--warn)]" : undefined}>
            {formatPercent(budget)}
          </span>
        </div>

        <GlassButton
          size="sm"
          variant="ghost"
          onClick={onOpenCommand}
          title={t("cmd.open")}
          aria-label={t("cmd.open")}
        >
          <Search className="h-3.5 w-3.5" />
          <kbd className="hidden font-mono text-[11px] text-[var(--faint)] md:inline">⌘K</kbd>
        </GlassButton>

        <GlassButton
          size="icon"
          variant="ghost"
          onClick={toggleIngest}
          title={t("topbar.toggleIngest")}
          aria-label={t("topbar.toggleIngest")}
          aria-pressed={ingestOpen}
          className={ingestOpen ? "text-[var(--accent)]" : undefined}
        >
          <PanelRight className="h-4 w-4" />
        </GlassButton>

        <GlassButton
          size="sm"
          variant="ghost"
          onClick={() => {
            const next = locale === "zh" ? "en" : "zh";
            setLanguage(next);
            applyLanguage(next);
          }}
          title={t("topbar.language")}
          aria-label={t("topbar.language")}
        >
          <Languages className="h-3.5 w-3.5" />
          <span className="font-mono text-[12px]">{locale === "zh" ? "中" : "EN"}</span>
        </GlassButton>

        <div className="relative">
          <GlassButton
            size="icon"
            variant="ghost"
            onClick={() => setThemeMenu((open) => !open)}
            title={t("topbar.theme")}
            aria-label={t("topbar.theme")}
            aria-expanded={themeMenu}
          >
            <Palette className="h-4 w-4" />
          </GlassButton>
          {themeMenu ? (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setThemeMenu(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 top-11 z-20 w-48 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-2xl">
                {THEME_IDS.map((id) => (
                  <button
                    key={id}
                    onClick={() => {
                      setTheme(id);
                      applyTheme(id);
                      setThemeMenu(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition",
                      theme === id
                        ? "bg-[var(--accent)]/10 text-[var(--ink)]"
                        : "text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]",
                    )}
                  >
                    <span className="flex overflow-hidden rounded-full ring-1 ring-[var(--line)]">
                      {THEME_SWATCHES[id].map((color) => (
                        <span key={color} className="h-3 w-3" style={{ background: color }} />
                      ))}
                    </span>
                    <span className="flex-1">{t(themeLabelKey(id))}</span>
                    {theme === id ? <Check className="h-3 w-3" /> : null}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <GlassButton
          size="sm"
          onClick={onOpenSettings}
          className={apiKey ? undefined : "border-[var(--warn)]/50 text-[var(--warn)]"}
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {apiKey ? t("topbar.settings") : t("topbar.addKey")}
          </span>
        </GlassButton>
      </div>
    </header>
  );
}

"use client";

import { useState } from "react";
import { Check, Copy, Download, FileSearch, Layers, Zap } from "lucide-react";
import { GlassButton } from "./Glass";
import { MarkdownView } from "./MarkdownView";
import { useSynthStore } from "@/lib/store";
import { useI18n } from "@/lib/use-i18n";
import { formatTokens } from "@/lib/usage";
import { contextWindowOf } from "@/lib/models";

export function ReportPanel() {
  const report = useSynthStore((s) => s.report);
  const contextMeta = useSynthStore((s) => s.contextMeta);
  const context = useSynthStore((s) => s.context);
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  if (!report) return <Hero />;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const download = () => {
    const blob = new Blob([report], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "subq-synth-report.md";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-[12px] text-[var(--faint)]">
          <FileSearch className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="truncate">{t("report.meta")}</span>
          {contextMeta ? (
            <span className="shrink-0 font-mono">
              · {t("report.tokensInContext", { count: formatTokens(contextMeta.estimatedTokens) })}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <GlassButton size="sm" onClick={() => void copy()}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t("common.copied") : t("common.copy")}
          </GlassButton>
          <GlassButton size="sm" onClick={download}>
            <Download className="h-3.5 w-3.5" />
            {t("report.download")}
          </GlassButton>
        </div>
      </div>
      <div className="m-3 flex-1 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-4 md:p-5">
        <div className="md mx-auto max-w-3xl">
          {contextMeta?.totalFileCount &&
          contextMeta.totalFileCount > contextMeta.fileCount ? (
            <p className="mb-4 border border-[var(--warn)]/25 bg-[var(--warn)]/[0.06] px-3 py-2 text-[12px] leading-relaxed text-[var(--warn)]/85">
              {t("scope.banner", {
                included: contextMeta.fileCount,
                total: contextMeta.totalFileCount,
              })}
            </p>
          ) : null}
          {!context ? (
            <p className="mb-4 rounded-lg border border-[var(--warn)]/25 bg-[var(--warn)]/[0.06] px-3 py-2 text-[12px] leading-relaxed text-[var(--warn)]/85">
              {t("report.missingContext")}
            </p>
          ) : null}
          <MarkdownView>{report}</MarkdownView>
        </div>
      </div>
    </div>
  );
}

function Hero() {
  const { t } = useI18n();
  const customModels = useSynthStore((s) => s.customModels);
  const activeModelId = useSynthStore((s) => s.activeModelId);
  const window = contextWindowOf(customModels, activeModelId);
  const features = [
    { icon: Layers, title: t("hero.f1.title"), body: t("hero.f1.body") },
    { icon: Zap, title: t("hero.f2.title"), body: t("hero.f2.body") },
    { icon: FileSearch, title: t("hero.f3.title"), body: t("hero.f3.body") },
  ];

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="mx-auto max-w-2xl py-6 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--accent)]/20 to-[var(--accent-2)]/20 ring-1 ring-[var(--line-strong)]">
          <Layers className="h-6 w-6 text-[var(--accent)]" />
        </div>
        <h2 className="text-gradient text-2xl font-semibold tracking-tight">
          {t("hero.title", { window: formatTokens(window) })}
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[var(--muted)]">
          {t("hero.body")}
        </p>
        <div className="mt-8 grid gap-3 text-left sm:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <div
              key={title}
              className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)]/50 p-3.5 transition hover:border-[var(--line-strong)]"
            >
              <Icon className="h-4 w-4 text-[var(--accent)]/80" />
              <h3 className="mt-2 text-xs font-semibold text-[var(--ink)]">{title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--faint)]">{body}</p>
            </div>
          ))}
        </div>
        <p className="mt-7 font-mono text-[11px] uppercase tracking-[0.22em] text-[var(--faint)]">
          {t("hero.flow")}
        </p>
      </div>
    </div>
  );
}

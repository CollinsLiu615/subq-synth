"use client";

import { Database, Gauge, Zap } from "lucide-react";
import { GlassCard } from "./Glass";
import { useSynthStore } from "@/lib/store";
import { useI18n } from "@/lib/use-i18n";
import { aggregateUsage, cacheHitRate, formatPercent, formatTokens } from "@/lib/usage";
import { pricingOf } from "@/lib/models";
import { cacheSavings, costOf, formatUsd, hasPricing } from "@/lib/pricing";

export function UsageBar() {
  const usageLog = useSynthStore((s) => s.usageLog);
  const contextMeta = useSynthStore((s) => s.contextMeta);
  const customModels = useSynthStore((s) => s.customModels);
  const { t } = useI18n();
  const total = aggregateUsage(usageLog);
  const hitRate = cacheHitRate(total);
  const last = usageLog[usageLog.length - 1];
  const pricingFor = (record: { modelId?: string }) =>
    pricingOf(customModels, record.modelId ?? "subq");
  const priced = usageLog.some((record) => hasPricing(pricingFor(record)));
  const cost = usageLog.reduce((sum, record) => sum + costOf(record, pricingFor(record)), 0);
  const saved = usageLog.reduce(
    (sum, record) => sum + cacheSavings(record, pricingFor(record)),
    0,
  );

  return (
    <GlassCard className="px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[12px]">
        <span className="flex items-center gap-1.5 text-[var(--faint)]">
          <Gauge className="h-3.5 w-3.5 text-[var(--accent)]" />
          {t("usage.title")}
        </span>
        <Metric label={t("usage.in")} value={formatTokens(total.promptTokens)} />
        <Metric label={t("usage.out")} value={formatTokens(total.completionTokens)} />
        <Metric label={t("usage.cached")} value={formatTokens(total.cachedTokens)} accent />
        <Metric
          label={t("usage.hitRate")}
          value={formatPercent(hitRate)}
          accent={hitRate > 0}
        />
        <Metric label={t("usage.requests")} value={String(usageLog.length)} />
        {priced ? (
          <>
            <Metric label={t("usage.cost")} value={formatUsd(cost)} />
            <Metric label={t("usage.saved")} value={formatUsd(saved)} accent />
          </>
        ) : null}
        {last ? (
          <span className="ml-auto hidden text-[11px] text-[var(--faint)] md:inline">
            {t("usage.last")} · {last.kind}
            {last.mode ? `/${last.mode}` : ""} · {t("chat.cached")}{" "}
            {formatTokens(last.cachedTokens)}/{formatTokens(last.promptTokens)}
          </span>
        ) : null}
        {contextMeta ? (
          <span className="hidden items-center gap-1.5 text-[11px] text-[var(--faint)] lg:flex">
            <Database className="h-3 w-3" />
            {t("usage.prefix")} {contextMeta.prefixHash.slice(0, 8)}
          </span>
        ) : null}
        {hitRate > 0 ? (
          <span className="flex items-center gap-1 rounded-full border border-[var(--accent)]/25 bg-[var(--accent)]/[0.08] px-2 py-0.5 text-[11px] text-[var(--accent)]">
            <Zap className="h-2.5 w-2.5" />
            {t("usage.cacheActive")}
          </span>
        ) : null}
      </div>
    </GlassCard>
  );
}

function Metric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-[11px] uppercase tracking-wider text-[var(--faint)]">{label}</span>
      <span className={accent ? "text-[var(--accent)]" : "text-[var(--ink)]/80"}>{value}</span>
    </span>
  );
}

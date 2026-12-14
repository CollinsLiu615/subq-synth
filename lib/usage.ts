import type { Usage, UsageRecord } from "./types";

export function emptyUsage(): Usage {
  return {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    reasoningTokens: 0,
  };
}

/** Sum two usage records (used when one request spans several model rounds). */
export function addUsage(a: Usage, b: Usage): Usage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    cachedTokens: a.cachedTokens + b.cachedTokens,
    reasoningTokens: a.reasoningTokens + b.reasoningTokens,
  };
}

export function aggregateUsage(records: UsageRecord[]): Usage {
  return records.reduce<Usage>((acc, r) => ({
    promptTokens: acc.promptTokens + r.promptTokens,
    completionTokens: acc.completionTokens + r.completionTokens,
    totalTokens: acc.totalTokens + r.totalTokens,
    cachedTokens: acc.cachedTokens + r.cachedTokens,
    reasoningTokens: acc.reasoningTokens + r.reasoningTokens,
  }), emptyUsage());
}

export function cacheHitRate(usage: Usage): number {
  return usage.promptTokens > 0 ? usage.cachedTokens / usage.promptTokens : 0;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(value >= 0.1 ? 0 : 1)}%`;
}

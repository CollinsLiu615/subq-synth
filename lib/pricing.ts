import type { Usage } from "./types";

/** USD per 1M tokens. */
export type Pricing = {
  input: number;
  cached: number;
  output: number;
};

export const FREE_PRICING: Pricing = { input: 0, cached: 0, output: 0 };

export function hasPricing(pricing: Pricing): boolean {
  return pricing.input > 0 || pricing.cached > 0 || pricing.output > 0;
}

/** Estimated USD for one usage record. */
export function costOf(usage: Usage, pricing: Pricing): number {
  const uncached = Math.max(0, usage.promptTokens - usage.cachedTokens);
  return (
    (uncached * pricing.input +
      usage.cachedTokens * pricing.cached +
      usage.completionTokens * pricing.output) /
    1_000_000
  );
}

/** What caching saved compared to paying the normal input price. */
export function cacheSavings(usage: Usage, pricing: Pricing): number {
  return (usage.cachedTokens * Math.max(0, pricing.input - pricing.cached)) / 1_000_000;
}

export function formatUsd(value: number): string {
  if (value === 0) return "$0";
  if (value < 0.0001) return "<$0.0001";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

import OpenAI from "openai";
import type { Usage } from "./types";

export const SUBQ_MODEL = process.env.SUBQ_MODEL ?? "subq-savant-1.4";

export function subqBaseUrl(): string {
  return process.env.SUBQ_BASE_URL ?? "https://api.subq.ai/v1";
}

/**
 * One client factory for both SubQ and user-configured OpenAI-compatible
 * endpoints. A local server may not need a key, but the SDK requires a
 * non-empty string, so a placeholder is used in that case.
 */
export function createModelClient(apiKey: string, baseUrl?: string): OpenAI {
  return new OpenAI({
    apiKey: apiKey || "not-needed",
    baseURL: baseUrl || subqBaseUrl(),
    timeout: 10 * 60 * 1000,
    maxRetries: 1,
  });
}

type RawUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  completion_tokens_details?: { reasoning_tokens?: number } | null;
  /** DeepSeek-style cache accounting. */
  prompt_cache_hit_tokens?: number;
};

export function mapUsage(raw: RawUsage | null | undefined): Usage {
  return {
    promptTokens: raw?.prompt_tokens ?? 0,
    completionTokens: raw?.completion_tokens ?? 0,
    totalTokens: raw?.total_tokens ?? 0,
    cachedTokens:
      raw?.prompt_tokens_details?.cached_tokens ?? raw?.prompt_cache_hit_tokens ?? 0,
    reasoningTokens: raw?.completion_tokens_details?.reasoning_tokens ?? 0,
  };
}

type RawMessage = {
  content?: string | null;
  reasoning?: string | null;
  reasoning_content?: string | null;
};

/** SubQ returns `reasoning`; some other providers use `reasoning_content`. */
export function extractReasoning(message: unknown): string | null {
  const m = message as RawMessage | undefined;
  return m?.reasoning ?? m?.reasoning_content ?? null;
}

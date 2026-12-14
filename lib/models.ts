import type { CustomModel } from "./types";
import type { Pricing } from "./pricing";

export type ModelPreset = {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  needsKey: boolean;
  contextWindow: number;
};

/** SubQ's window is the product's reason to exist; override with env if it grows. */
export const SUBQ_CONTEXT_WINDOW =
  Number(process.env.NEXT_PUBLIC_SUBQ_CONTEXT_WINDOW) || 4_000_000;

/** SubQ prices are configurable because they change (and have been free in preview). */
export const SUBQ_PRICING: Pricing = {
  input: Number(process.env.NEXT_PUBLIC_SUBQ_PRICE_INPUT) || 0,
  cached: Number(process.env.NEXT_PUBLIC_SUBQ_PRICE_CACHED) || 0,
  output: Number(process.env.NEXT_PUBLIC_SUBQ_PRICE_OUTPUT) || 0,
};

/** Conservative fallback when a custom endpoint does not declare its window. */
export const DEFAULT_CONTEXT_WINDOW = 128_000;

/** Common OpenAI-compatible endpoints. Values are editable after filling. */
export const MODEL_PRESETS: ModelPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o",
    contextWindow: 128000,
    needsKey: true,
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    contextWindow: 128000,
    needsKey: true,
  },
  {
    id: "qwen",
    label: "Qwen / DashScope",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    contextWindow: 131072,
    needsKey: true,
  },
  {
    id: "moonshot",
    label: "Moonshot",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    contextWindow: 128000,
    needsKey: true,
  },
  {
    id: "zhipu",
    label: "Zhipu",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4",
    contextWindow: 128000,
    needsKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o",
    contextWindow: 128000,
    needsKey: true,
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "llama3.2",
    contextWindow: 131072,
    needsKey: false,
  },
  {
    id: "lmstudio",
    label: "LM Studio (local)",
    baseUrl: "http://127.0.0.1:1234/v1",
    model: "local-model",
    contextWindow: 32768,
    needsKey: false,
  },
];

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"]);

export function contextWindowOf(models: CustomModel[], activeId: string): number {
  if (activeId === "subq") return SUBQ_CONTEXT_WINDOW;
  const model = models.find((m) => m.id === activeId);
  return model?.contextWindow && model.contextWindow > 0
    ? model.contextWindow
    : DEFAULT_CONTEXT_WINDOW;
}

export function pricingOf(models: CustomModel[], activeId: string): Pricing {
  if (activeId === "subq") return SUBQ_PRICING;
  const model = models.find((m) => m.id === activeId);
  return {
    input: model?.priceInput ?? 0,
    cached: model?.priceCached ?? 0,
    output: model?.priceOutput ?? 0,
  };
}

/** Leave headroom for the answer, reasoning and the serialization envelope. */
export function contextBudgetOf(window: number): number {
  return Math.floor(window * 0.9);
}

/**
 * Normalize a user-entered endpoint into an OpenAI-SDK base URL:
 * add a scheme for bare hosts, drop /chat/completions, default the path to /v1.
 * Returns "" when the value cannot be a valid http(s) URL.
 */
export function normalizeBaseUrl(input: string): string {
  let value = input.trim();
  if (!value) return "";

  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    const host = value.split("/")[0].split(":")[0].toLowerCase();
    value = `${LOCAL_HOSTS.has(host) ? "http" : "https"}://${value}`;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";

  url.search = "";
  url.hash = "";
  let pathname = url.pathname.replace(/\/+$/, "");
  if (pathname.endsWith("/chat/completions")) {
    pathname = pathname.slice(0, -"/chat/completions".length);
  }
  if (pathname === "") pathname = "/v1";
  url.pathname = pathname;

  return url.toString().replace(/\/$/, "");
}

export type ModelForm = {
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  sendReasoningEffort: boolean;
  supportsTools: boolean;
  contextWindow: string;
  priceInput: string;
  priceCached: string;
  priceOutput: string;
};

export type ModelFormError = "baseUrl" | "model";

/** Validate a model form; returns the normalized model or the first bad field. */
export function validateModelForm(
  form: ModelForm,
): { ok: true; value: Omit<CustomModel, "id" | "createdAt"> } | { ok: false; error: ModelFormError } {
  const baseUrl = normalizeBaseUrl(form.baseUrl);
  if (!baseUrl) return { ok: false, error: "baseUrl" };
  const model = form.model.trim();
  if (!model) return { ok: false, error: "model" };
  return {
    ok: true,
    value: {
      name: form.name.trim() || model.split("/").pop() || model,
      baseUrl,
      model,
      apiKey: form.apiKey.trim(),
      sendReasoningEffort: form.sendReasoningEffort,
      supportsTools: form.supportsTools,
      contextWindow: positive(form.contextWindow, DEFAULT_CONTEXT_WINDOW),
      priceInput: nonNegative(form.priceInput),
      priceCached: nonNegative(form.priceCached),
      priceOutput: nonNegative(form.priceOutput),
    },
  };
}

function positive(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function nonNegative(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

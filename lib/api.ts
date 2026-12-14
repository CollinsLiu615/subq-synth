import { NextResponse } from "next/server";
import { normalizeBaseUrl } from "./models";
import { EFFORTS, type Effort, type Locale, type ModelTarget, type PermissionMode } from "./types";

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export async function readJson(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function getApiKey(request: Request): string | null {
  // x-model-api-key is the generic header; x-subq-api-key stays supported.
  const key = (
    request.headers.get("x-model-api-key") ??
    request.headers.get("x-subq-api-key") ??
    ""
  ).trim();
  return key ? key : null;
}

/** Whole-repo payloads are large, but they are not unbounded. */
export const MAX_REQUEST_BYTES = 64 * 1024 * 1024;

export function rejectOversized(request: Request): NextResponse | null {
  const header = request.headers.get("content-length");
  if (!header) return null;
  const length = Number(header);
  if (Number.isFinite(length) && length > MAX_REQUEST_BYTES) {
    return jsonError(
      `Request body exceeds ${(MAX_REQUEST_BYTES / (1024 * 1024)).toFixed(0)} MB.`,
      413,
    );
  }
  return null;
}

export function parseEffort(value: unknown): Effort | undefined {
  // SubQ accepts OpenAI-compat aliases; normalize them to the documented set.
  if (value === "minimal") return "low";
  if (value === "medium") return "high";
  if (value === "xhigh") return "max";
  return typeof value === "string" && (EFFORTS as string[]).includes(value)
    ? (value as Effort)
    : undefined;
}

export function parseMode(value: unknown): "audit" | "ask" | "plan" {
  if (value === "audit") return "audit";
  if (value === "plan") return "plan";
  return "ask";
}

export function parseLocale(value: unknown): Locale {
  return value === "zh" ? "zh" : "en";
}

export function parseMaxTokens(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), 200_000);
}

export function parsePermission(value: unknown): PermissionMode {
  return value === "workspace" || value === "full" ? value : "readonly";
}

/** The request may target SubQ (default) or a user-configured endpoint. */
export function parseModelTarget(body: {
  provider?: unknown;
  baseUrl?: unknown;
  model?: unknown;
  sendReasoningEffort?: unknown;
  sendTools?: unknown;
}): { ok: true; target: ModelTarget } | { ok: false; error: string } {
  if (body.provider !== "custom") {
    return {
      ok: true,
      target: { provider: "subq", sendReasoningEffort: true, sendTools: true },
    };
  }
  const baseUrl =
    typeof body.baseUrl === "string" ? normalizeBaseUrl(body.baseUrl) : "";
  if (!baseUrl) {
    return { ok: false, error: "A valid http(s) base URL is required for a custom model." };
  }
  const model = typeof body.model === "string" ? body.model.trim() : "";
  if (!model || model.length > 200) {
    return { ok: false, error: "A model id is required for a custom model." };
  }
  return {
    ok: true,
    target: {
      provider: "custom",
      baseUrl,
      model,
      sendReasoningEffort: body.sendReasoningEffort === true,
      sendTools: body.sendTools !== false,
    },
  };
}

type UpstreamError = {
  status?: number;
  message?: string;
  error?: { message?: string };
};

/**
 * Turn an OpenAI-SDK error into a short, actionable response. The upstream
 * body is never echoed wholesale: it can contain request fragments and the
 * key is only ever held in memory.
 */
export function upstreamError(error: unknown): NextResponse {
  const e = error as UpstreamError;
  const status = typeof e?.status === "number" ? e.status : undefined;
  const message =
    e?.error?.message ?? e?.message ?? (error instanceof Error ? error.message : "Unknown error");

  if (status === 401 || status === 403) {
    return jsonError("The model endpoint rejected the API key. Check it in Settings.", 401);
  }
  if (status === 429) {
    return jsonError("The model endpoint rate limit was reached. Wait a moment and retry.", 429);
  }
  if (status === 400 || status === 422) {
    return jsonError(`The model endpoint rejected the request: ${message}`, 400);
  }
  if (status === 402) {
    return jsonError("The model endpoint reports no remaining credits for this key.", 402);
  }
  return jsonError(
    `Model request failed${status ? ` (${status})` : ""}: ${message}`,
    502,
  );
}

import { NextResponse } from "next/server";
import {
  getApiKey,
  jsonError,
  parseEffort,
  parseLocale,
  parseMaxTokens,
  parseModelTarget,
  readJson,
  rejectOversized,
  upstreamError,
} from "@/lib/api";
import { groupOf, type ManifestEntry } from "@/lib/auto-context";
import { buildPlanMessages, PLAN_SCHEMA } from "@/lib/plan";
import { callWithDowngrade } from "@/lib/model-fallback";
import { createModelClient, mapUsage, SUBQ_MODEL } from "@/lib/subq";
import { guardLocalRequest } from "@/lib/guard";

export const runtime = "nodejs";
export const maxDuration = 300;

type PlanBody = {
  manifest?: unknown;
  budget?: unknown;
  rules?: unknown;
  locale?: unknown;
  effort?: unknown;
  provider?: unknown;
  baseUrl?: unknown;
  model?: unknown;
  sendReasoningEffort?: unknown;
  workspaceId?: unknown;
  maxTokens?: unknown;
};

const MAX_ENTRIES = 100_000;
const MAX_BUDGET = 4_000_000;

function parseManifest(input: unknown): ManifestEntry[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ENTRIES) {
    return null;
  }
  const seen = new Set<string>();
  const entries: ManifestEntry[] = [];
  for (const raw of input) {
    const item = raw as Record<string, unknown>;
    if (!item || typeof item.path !== "string") return null;
    const path = item.path;
    if (path.length === 0 || path.length > 1000) return null;
    const tokens = item.tokens;
    if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens < 0) {
      return null;
    }
    if (seen.has(path)) continue;
    seen.add(path);
    entries.push({
      path,
      tokens: Math.floor(tokens),
      bytes:
        typeof item.bytes === "number" && Number.isFinite(item.bytes)
          ? Math.floor(item.bytes)
          : 0,
      group: typeof item.group === "string" ? item.group.slice(0, 200) : groupOf(path),
      preview:
        typeof item.preview === "string" ? item.preview.slice(0, 200) : undefined,
    });
  }
  return entries.length > 0 ? entries : null;
}

export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const apiKey = getApiKey(request);
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as PlanBody | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const manifest = parseManifest(body.manifest);
  if (!manifest) {
    return jsonError("manifest must be a non-empty array of {path, tokens}.", 400);
  }

  const budget =
    typeof body.budget === "number" && Number.isFinite(body.budget) && body.budget > 0
      ? Math.min(Math.floor(body.budget), MAX_BUDGET)
      : Math.floor(MAX_BUDGET * 0.9);

  const rules = Array.isArray(body.rules)
    ? body.rules
        .filter((rule): rule is string => typeof rule === "string")
        .slice(0, 50)
        .map((rule) => rule.slice(0, 200))
    : [];

  const effort = parseEffort(body.effort);
  if (body.effort !== undefined && effort === undefined) {
    return jsonError("effort must be one of low, high, max.", 400);
  }

  const parsedTarget = parseModelTarget(body);
  if (!parsedTarget.ok) return jsonError(parsedTarget.error, 400);
  const target = parsedTarget.target;
  if (!apiKey && target.provider === "subq") {
    return jsonError("Missing x-subq-api-key header.", 401);
  }

  const messages = buildPlanMessages({
    entries: manifest,
    budget,
    rules,
    locale: parseLocale(body.locale),
  });

  const payload: Record<string, unknown> = {
    model: target.model ?? SUBQ_MODEL,
    messages,
  };
  const maxTokens = parseMaxTokens(body.maxTokens);
  if (effort && target.sendReasoningEffort) payload.reasoning_effort = effort;
  if (maxTokens) payload.max_tokens = maxTokens;
  if (target.provider === "subq") {
    const workspaceId =
      typeof body.workspaceId === "string" ? body.workspaceId.slice(0, 200) : "";
    payload.prompt_cache_key = `${workspaceId || "default"}:plan`;
  }
  // Structured outputs are a SubQ (and OpenAI) feature; other compatible
  // servers may reject the field, so it is only sent to SubQ.
  if (target.provider === "subq") {
    payload.response_format = {
      type: "json_schema",
      json_schema: {
        name: "context_plan",
        strict: true,
        schema: PLAN_SCHEMA,
      },
    };
  }

  try {
    const client = createModelClient(apiKey ?? "", target.baseUrl);
    const downgraded = new Set<string>();
    const completion = await callWithDowngrade(
      payload,
      (next) =>
        client.chat.completions.create(next as never, { signal: request.signal }),
      downgraded,
    );
    const text = completion.choices[0]?.message?.content ?? "";
    return NextResponse.json({
      text,
      usage: mapUsage(completion.usage),
      budget,
      downgraded: [...downgraded],
    });
  } catch (error) {
    return upstreamError(error);
  }
}

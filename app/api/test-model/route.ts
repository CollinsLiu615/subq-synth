import { NextResponse } from "next/server";
import {
  getApiKey,
  jsonError,
  parseModelTarget,
  readJson,
  rejectOversized,
} from "@/lib/api";
import { guardLocalRequest } from "@/lib/guard";
import { subqBaseUrl } from "@/lib/subq";
import { checkOutboundUrl } from "@/lib/url-policy";

export const runtime = "nodejs";

/**
 * Cheap connectivity probe for a configured endpoint: GET /models with a
 * 10s timeout. It never sends a completion, so it costs no tokens.
 */
export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as {
    provider?: unknown;
    baseUrl?: unknown;
    model?: unknown;
  } | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const parsed = parseModelTarget(body);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  const target = parsed.target;

  const apiKey = getApiKey(request);
  if (!apiKey && target.provider === "subq") {
    return jsonError("Missing x-subq-api-key header.", 401);
  }

  const base = (target.baseUrl ?? subqBaseUrl()).replace(/\/+$/, "");
  const policy = await checkOutboundUrl(`${base}/models`);
  if (policy) return jsonError(policy, 400);

  const started = Date.now();
  try {
    const response = await fetch(`${base}/models`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(10_000),
      redirect: "manual",
    });
    const latency = Date.now() - started;
    const text = await response.text().catch(() => "");

    if (!response.ok) {
      return NextResponse.json({
        ok: false,
        latency,
        status: response.status,
        error: (text || response.statusText).slice(0, 300),
      });
    }

    let models: string[] = [];
    try {
      const json = JSON.parse(text) as { data?: { id?: unknown }[] };
      models = Array.isArray(json.data)
        ? json.data
            .map((model) => (typeof model?.id === "string" ? model.id : null))
            .filter((id): id is string => Boolean(id))
            .slice(0, 50)
        : [];
    } catch {
      // Non-JSON but 2xx: still a reachable endpoint.
    }

    return NextResponse.json({ ok: true, latency, status: response.status, models });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      latency: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

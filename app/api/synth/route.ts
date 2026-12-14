import { NextResponse } from "next/server";
import { getApiKey, parseMaxTokens, jsonError, parseEffort, parseLocale, parseModelTarget, readJson, rejectOversized, upstreamError } from "@/lib/api";
import { buildContextWithRules, detectRulesFiles, estimateTokens, prefixFingerprint } from "@/lib/context";
import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, shouldIncludeFile } from "@/lib/files";
import { translate } from "@/lib/i18n";
import { buildSynthMessages } from "@/lib/messages";
import { callWithDowngrade } from "@/lib/model-fallback";
import { createModelClient, mapUsage, SUBQ_MODEL } from "@/lib/subq";
import type { IngestedFile } from "@/lib/types";
import { guardLocalRequest } from "@/lib/guard";

export const runtime = "nodejs";
export const maxDuration = 300;

type SynthBody = {
  files?: unknown;
  effort?: unknown;
  locale?: unknown;
  provider?: unknown;
  baseUrl?: unknown;
  model?: unknown;
  sendReasoningEffort?: unknown;
  totalFileCount?: unknown;
  workspaceId?: unknown;
  maxTokens?: unknown;
  includeRepoMap?: unknown;
};

function parseFiles(input: unknown): IngestedFile[] | { error: string } {
  if (!Array.isArray(input) || input.length === 0) {
    return { error: "Upload at least one text file before synthesizing." };
  }
  const encoder = new TextEncoder();
  const files: IngestedFile[] = [];
  const seen = new Set<string>();
  let total = 0;

  for (const raw of input) {
    const item = raw as { path?: unknown; content?: unknown };
    if (!item || typeof item.path !== "string" || typeof item.content !== "string") {
      return { error: "Each file needs a string path and string content." };
    }
    const path = item.path;
    if (path.length === 0 || path.length > 1000) {
      return { error: "File paths must be 1-1000 characters." };
    }
    if (seen.has(path)) return { error: `Duplicate file path: ${path}` };
    seen.add(path);
    const content = item.content;
    const bytes = encoder.encode(content).length;
    const verdict = shouldIncludeFile(path, bytes);
    if (!verdict.ok) return { error: `${path}: ${verdict.reason}` };
    if (bytes > MAX_FILE_BYTES) return { error: `${path}: file too large` };
    total += bytes;
    if (total > MAX_TOTAL_BYTES) {
      return { error: `Total context exceeds ${(MAX_TOTAL_BYTES / (1024 * 1024)).toFixed(0)} MB.` };
    }
    files.push({ path, content, bytes });
  }
  return files;
}

export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const apiKey = getApiKey(request);
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as SynthBody | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const parsed = parseFiles(body.files);
  if (!Array.isArray(parsed)) return jsonError(parsed.error, 400);

  const maxTokens = parseMaxTokens(body.maxTokens);
  const effort = parseEffort(body.effort);
  if (body.effort !== undefined && effort === undefined) {
    return jsonError("effort must be one of low, high, max.", 400);
  }

  const parsedTarget = parseModelTarget(body);
  if (!parsedTarget.ok) return jsonError(parsedTarget.error, 400);
  const target = parsedTarget.target;
  // Local OpenAI-compatible servers often need no key; SubQ always does.
  if (!apiKey && target.provider === "subq") {
    return jsonError("Missing x-subq-api-key header.", 401);
  }

  const totalFileCount =
    typeof body.totalFileCount === "number" && Number.isFinite(body.totalFileCount)
      ? Math.max(parsed.length, Math.floor(body.totalFileCount))
      : parsed.length;
  const contextWithRules = buildContextWithRules(parsed, {
    totalFiles: totalFileCount,
    includeRepoMap: body.includeRepoMap !== false,
  });
  const rulesFiles = detectRulesFiles(parsed);
  const prefixHash = prefixFingerprint(contextWithRules);
  const messages = buildSynthMessages(contextWithRules, parseLocale(body.locale));

  // `reasoning_effort` is a top-level SubQ field. The OpenAI SDK's types do not
  // know it, so the payload is intentionally loosely typed; extra_body would be
  // ignored by the SDK and must never be used. Providers that reject unknown
  // fields can opt out per model.
  const payload: Record<string, unknown> = {
    model: target.model ?? SUBQ_MODEL,
    messages,
  };
  if (effort && target.sendReasoningEffort) payload.reasoning_effort = effort;
  if (maxTokens) payload.max_tokens = maxTokens;
  if (target.provider === "subq") {
    const workspaceId =
      typeof body.workspaceId === "string" ? body.workspaceId.slice(0, 200) : "";
    payload.prompt_cache_key = `${workspaceId || "default"}:${prefixHash}`;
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
    const choice = completion.choices[0];
    const rawReport = choice?.message?.content ?? "";
    const truncated = choice?.finish_reason === "length";
    const report = rawReport.trim()
      ? rawReport
      : truncated
        ? translate(parseLocale(body.locale), "agent.outputLimit")
        : "Savant returned an empty report. Try synthesizing again with a smaller file set.";

    return NextResponse.json({
      report,
      contextWithRules,
      hasRules: rulesFiles.length > 0,
      rulesFiles,
      usage: mapUsage(completion.usage),
      prefixHash,
      fileCount: parsed.length,
      totalBytes: parsed.reduce((sum, f) => sum + f.bytes, 0),
      downgraded: [...downgraded],
      estimatedTokens: estimateTokens(contextWithRules),
    });
  } catch (error) {
    return upstreamError(error);
  }
}

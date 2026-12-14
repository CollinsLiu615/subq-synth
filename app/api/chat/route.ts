import { NextResponse } from "next/server";
import {
  getApiKey,
  jsonError,
  parseEffort,
  parseMaxTokens,
  parseLocale,
  parseMode,
  parseModelTarget,
  parsePermission,
  readJson,
  rejectOversized,
  upstreamError,
} from "@/lib/api";
import { NOOP_EMIT, runAgent } from "@/lib/agent";
import { sseResponse } from "@/lib/sse";
import { guardLocalRequest } from "@/lib/guard";
import { buildChatMessages } from "@/lib/messages";
import { prefixFingerprint } from "@/lib/context";
import { createModelClient, SUBQ_MODEL } from "@/lib/subq";
import { toolDefinitions } from "@/lib/tools";
import type { Mode } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

type ChatBody = {
  contextWithRules?: unknown;
  history?: unknown;
  question?: unknown;
  mode?: unknown;
  effort?: unknown;
  locale?: unknown;
  provider?: unknown;
  baseUrl?: unknown;
  model?: unknown;
  sendReasoningEffort?: unknown;
  sendTools?: unknown;
  permission?: unknown;
  rootPath?: unknown;
  conversationId?: unknown;
  workspaceId?: unknown;
  maxTokens?: unknown;
  disabledTools?: unknown;
  stream?: unknown;
};

const MAX_HISTORY = 200;
const MAX_QUESTION_CHARS = 20_000;
const MAX_CONTEXT_CHARS = 64 * 1024 * 1024;

/** Validate and normalize the replayed wire history sent by the client. */
function parseHistory(input: unknown): unknown[] | null {
  if (!Array.isArray(input) || input.length > MAX_HISTORY) return null;
  const turns: unknown[] = [];
  for (const raw of input) {
    const turn = raw as Record<string, unknown>;
    if (!turn || typeof turn !== "object") return null;
    if (turn.role === "user") {
      if (typeof turn.content !== "string") return null;
      turns.push({ role: "user", content: turn.content });
    } else if (turn.role === "assistant") {
      const content = typeof turn.content === "string" ? turn.content : null;
      if (Array.isArray(turn.tool_calls)) {
        if (turn.tool_calls.length > 20) return null;
        const calls = [];
        for (const call of turn.tool_calls) {
          const c = call as Record<string, unknown>;
          const fn = c?.function as Record<string, unknown> | undefined;
          if (
            !c ||
            typeof c.id !== "string" ||
            !fn ||
            typeof fn.name !== "string" ||
            typeof fn.arguments !== "string"
          ) {
            return null;
          }
          calls.push({
            id: c.id,
            type: "function" as const,
            function: { name: fn.name, arguments: fn.arguments },
          });
        }
        turns.push({ role: "assistant", content, tool_calls: calls });
      } else if (content !== null) {
        turns.push({ role: "assistant", content });
      } else {
        return null;
      }
    } else if (turn.role === "tool") {
      if (typeof turn.tool_call_id !== "string" || typeof turn.content !== "string") {
        return null;
      }
      turns.push({
        role: "tool",
        tool_call_id: turn.tool_call_id,
        content: turn.content,
      });
    } else {
      return null;
    }
  }
  return turns;
}

export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const apiKey = getApiKey(request);
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as ChatBody | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const contextWithRules =
    typeof body.contextWithRules === "string" ? body.contextWithRules : "";
  if (contextWithRules.length > MAX_CONTEXT_CHARS) {
    return jsonError("Context is too large for one request.", 413);
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return jsonError("Question is empty.", 400);
  if (question.length > MAX_QUESTION_CHARS) return jsonError("Question is too long.", 400);

  const maxTokens = parseMaxTokens(body.maxTokens);
  const history = parseHistory(body.history);
  if (!history) {
    return jsonError("history must be a valid wire sequence of at most 200 turns.", 400);
  }

  const mode: Mode = parseMode(body.mode);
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

  const permission = parsePermission(body.permission);
  const rootPath = typeof body.rootPath === "string" ? body.rootPath.slice(0, 2000) : "";
  const conversationId =
    typeof body.conversationId === "string" ? body.conversationId.slice(0, 200) : undefined;
  const workspaceId =
    typeof body.workspaceId === "string" ? body.workspaceId.slice(0, 200) : "";
  const disabledTools = new Set(
    Array.isArray(body.disabledTools)
      ? body.disabledTools
          .filter((name): name is string => typeof name === "string")
          .slice(0, 50)
      : [],
  );
  // Plan mode is read-only by construction: no tools are offered.
  const tools =
    mode === "plan" || !target.sendTools
      ? []
      : toolDefinitions(permission, rootPath).filter(
          (tool) => !disabledTools.has(tool.function.name),
        );
  const prefixHash = prefixFingerprint(contextWithRules);

  const locale = parseLocale(body.locale);
  const baseMessages = buildChatMessages(
    contextWithRules,
    history as never,
    question,
    mode,
    locale,
  );

  const downgraded = new Set<string>();
  const shared = {
    client: createModelClient(apiKey ?? "", target.baseUrl),
    model: target.model ?? SUBQ_MODEL,
    messages: baseMessages as unknown[],
    tools,
    effort,
    sendEffort: target.sendReasoningEffort,
    rootPath,
    permission,
    signal: request.signal,
    includeStreamUsage: target.provider === "subq",
    // Writes always pause for approval when the model can write at all.
    approveWrites: permission !== "readonly" && tools.length > 0,
    allowSubagent: !disabledTools.has("spawn_subagent"),
    conversationId,
    locale,
    maxTokens,
    // One stable key per workspace+prefix lets SubQ route to the same cache.
    cacheKey:
      target.provider === "subq" ? `${workspaceId || "default"}:${prefixHash}` : undefined,
    downgraded,
  };

  try {
    if (body.stream !== true) {
      const result = await runAgent({ ...shared, stream: false, emit: NOOP_EMIT });
      return NextResponse.json({ ...result, prefixHash, downgraded: [...downgraded] });
    }
    return sseResponse(request, (send) =>
      runAgent({
        ...shared,
        stream: true,
        emit: {
          content: (text) => send({ type: "content", text }),
          reasoning: (text) => send({ type: "reasoning", text }),
          reset: () => send({ type: "reset" }),
          tool: (event) => send({ type: "tool", event }),
        },
      }).then((result) => ({ ...result, prefixHash, downgraded: [...downgraded] })),
    );
  } catch (error) {
    return upstreamError(error);
  }
}

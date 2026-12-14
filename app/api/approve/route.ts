import { NextResponse } from "next/server";
import {
  getApiKey,
  jsonError,
  parseEffort,
  parseLocale,
  parseModelTarget,
  parsePermission,
  readJson,
  rejectOversized,
  upstreamError,
} from "@/lib/api";
import { NOOP_EMIT, runAgent } from "@/lib/agent";
import { guardLocalRequest } from "@/lib/guard";
import { dropPending, peekPending } from "@/lib/pending";
import { sseResponse } from "@/lib/sse";
import { createModelClient, SUBQ_MODEL } from "@/lib/subq";
import { commandLine, runCommand } from "@/lib/commands";
import { applyHunks } from "@/lib/hunks";
import { applyApprovedWrite, toolDefinitions } from "@/lib/tools";
import type { HistoryTurn, ToolEvent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

type ApproveBody = {
  approvalId?: unknown;
  decisions?: unknown;
  effort?: unknown;
  provider?: unknown;
  baseUrl?: unknown;
  model?: unknown;
  sendReasoningEffort?: unknown;
  sendTools?: unknown;
  permission?: unknown;
  rootPath?: unknown;
  locale?: unknown;
  stream?: unknown;
};

/**
 * Second half of an approval-gated write: apply (or reject) the proposals,
 * then continue the agent loop from the stored wire state.
 */
export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as ApproveBody | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
  if (!approvalId) return jsonError("approvalId is required.", 400);
  const entry = peekPending(approvalId);
  if (!entry) return jsonError("This approval is unknown or expired.", 410);

  const decisions = Array.isArray(body.decisions)
    ? body.decisions.flatMap((raw) => {
        const decision = raw as { callId?: unknown; approved?: unknown; hunks?: unknown };
        if (typeof decision?.callId !== "string") return [];
        return [
          {
            callId: decision.callId,
            approved: decision.approved === true,
            hunks: Array.isArray(decision.hunks)
              ? decision.hunks.filter(
                  (n): n is number => typeof n === "number" && Number.isInteger(n),
                )
              : undefined,
          },
        ];
      })
    : [];

  const apiKey = getApiKey(request);
  const parsedTarget = parseModelTarget(body);
  if (!parsedTarget.ok) return jsonError(parsedTarget.error, 400);
  const target = parsedTarget.target;
  if (!apiKey && target.provider === "subq") {
    return jsonError("Missing x-subq-api-key header.", 401);
  }

  const effort = parseEffort(body.effort);
  if (body.effort !== undefined && effort === undefined) {
    return jsonError("effort must be one of low, high, max.", 400);
  }
  // The approval belongs to the workspace root it was proposed in. The client
  // cannot move it by sending a different root, and it cannot escalate either.
  const requestedRoot =
    typeof body.rootPath === "string" ? body.rootPath.slice(0, 2000) : "";
  if (requestedRoot && requestedRoot !== entry.rootPath) {
    return jsonError("This approval belongs to a different workspace root.", 409);
  }
  const rootPath = entry.rootPath;
  const requestedPermission = parsePermission(body.permission);
  const rank = { readonly: 0, workspace: 1, full: 2 } as const;
  const permission =
    rank[requestedPermission] < rank[entry.permission]
      ? requestedPermission
      : entry.permission;
  const tools = target.sendTools ? toolDefinitions(permission, rootPath) : [];

  const wire = [...entry.wire];
  const appliedEvents: ToolEvent[] = [];

  for (const write of entry.writes) {
    const decision = decisions.find((d) => d.callId === write.callId);
    // An explicit empty hunk list means "reject".
    const approved =
      decision?.approved === true &&
      !(decision.hunks !== undefined && decision.hunks.length === 0);
    if (approved) {
      const content =
        decision?.hunks && decision.hunks.length < write.hunks.length
          ? applyHunks(write.before, write.hunks, decision.hunks)
          : write.content;
      const result = await applyApprovedWrite(
        { path: write.path, content, expectedHash: write.expectedHash },
        { rootPath, permission },
      );
      if (result.ok) {
        wire[write.wireIndex] = {
          role: "tool",
          tool_call_id: write.callId,
          content: `APPROVED: ${write.name} applied to ${write.path}.${
            result.checkpointId ? ` checkpoint=${result.checkpointId}` : ""
          }`,
        };
        appliedEvents.push({
          name: write.name,
          path: write.path,
          ok: true,
          summary: "applied after approval",
          checkpointId: result.checkpointId ?? undefined,
          diff: write.diff,
        });
      } else {
        wire[write.wireIndex] = {
          role: "tool",
          tool_call_id: write.callId,
          content: `NOT APPLIED: ${result.error}`,
        };
        appliedEvents.push({
          name: write.name,
          path: write.path,
          ok: false,
          summary: result.error,
        });
      }
    } else {
      wire[write.wireIndex] = {
        role: "tool",
        tool_call_id: write.callId,
        content: "REJECTED by the user. The file was not changed.",
      };
      appliedEvents.push({
        name: write.name,
        path: write.path,
        ok: false,
        summary: "rejected by user",
      });
    }
  }
  for (const command of entry.commands) {
    const approved = decisions.some(
      (decision) => decision.callId === command.callId && decision.approved,
    );
    if (approved) {
      const executed = await runCommand(command, { rootPath, permission });
      wire[command.wireIndex] = {
        role: "tool",
        tool_call_id: command.callId,
        content: executed.content,
      };
      appliedEvents.push({
        name: "run_command",
        ok: executed.ok,
        path: command.cwd,
        summary: `$ ${commandLine(command)}`.slice(0, 120),
      });
    } else {
      wire[command.wireIndex] = {
        role: "tool",
        tool_call_id: command.callId,
        content: "REJECTED by the user. The command was not run.",
      };
      appliedEvents.push({
        name: "run_command",
        ok: false,
        summary: "rejected by user",
      });
    }
  }
  dropPending(approvalId);

  const pendingTurns = wire.slice(entry.roundStart, entry.roundEnd) as HistoryTurn[];
  const downgraded = new Set<string>();
  const shared = {
    client: createModelClient(apiKey ?? "", target.baseUrl),
    model: target.model ?? SUBQ_MODEL,
    messages: wire,
    tools,
    effort,
    sendEffort: target.sendReasoningEffort,
    rootPath,
    permission,
    signal: request.signal,
    includeStreamUsage: target.provider === "subq",
    approveWrites: permission !== "readonly" && tools.length > 0,
    downgraded,
    locale: parseLocale(body.locale),
  };

  try {
    if (body.stream !== true) {
      const result = await runAgent({ ...shared, stream: false, emit: NOOP_EMIT });
      return NextResponse.json({
        ...result,
        wireTurns: [...pendingTurns, ...result.wireTurns],
        toolEvents: [...appliedEvents, ...result.toolEvents],
        downgraded: [...downgraded],
      });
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
      }).then((result) => ({
        ...result,
        wireTurns: [...pendingTurns, ...result.wireTurns],
        toolEvents: [...appliedEvents, ...result.toolEvents],
        downgraded: [...downgraded],
      })),
    );
  } catch (error) {
    return upstreamError(error);
  }
}

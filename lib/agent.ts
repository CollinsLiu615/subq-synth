import type OpenAI from "openai";
import { commandProblem } from "./commands";
import { callWithDowngrade } from "./model-fallback";
import {
  createPending,
  type PendingCommandEntry,
  type PendingWrite,
} from "./pending";
import {
  executeTool,
  isWriteTool,
  proposeWrite,
  toolDefinitions,
  type ToolDefinition,
} from "./tools";
import { extractReasoning, mapUsage } from "./subq";
import { translate } from "./i18n";
import { formatTodos, parseTodos } from "./todo";
import { addUsage, emptyUsage } from "./usage";
import type {
  Effort,
  HistoryTurn,
  Locale,
  PendingApproval,
  PermissionMode,
  TodoItem,
  ToolEvent,
  Usage,
} from "./types";

export type AgentEmit = {
  content: (text: string) => void;
  reasoning: (text: string) => void;
  reset: () => void;
  tool: (event: ToolEvent) => void;
};

export type AgentResult = {
  answer: string;
  reasoning: string | null;
  usage: Usage;
  toolEvents: ToolEvent[];
  wireTurns: HistoryTurn[];
  pending?: PendingApproval;
  truncated?: boolean;
  todos?: TodoItem[];
};

export const NOOP_EMIT: AgentEmit = {
  content: () => undefined,
  reasoning: () => undefined,
  reset: () => undefined,
  tool: () => undefined,
};

export const MAX_TOOL_ROUNDS = 5;
export const MAX_TOOL_CHARS = 200_000;
const MAX_SUBAGENT_CHARS = 20_000;

const SUBAGENT_SYSTEM = `You are a focused subagent inside SubQ Synth. You have read-only local tools (list, read, search, git). Investigate the task, then return a concise, concrete answer with file paths. Do not ask questions and do not propose writes.`;

type AccumulatedCall = { id: string; name: string; arguments: string };

type StreamDelta = {
  content?: string | null;
  reasoning?: string | null;
  tool_calls?: {
    index: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }[];
};

export type AgentOptions = {
  client: OpenAI;
  model: string;
  messages: unknown[];
  tools: ToolDefinition[];
  effort?: Effort;
  sendEffort: boolean;
  rootPath: string;
  permission: PermissionMode;
  signal: AbortSignal;
  stream: boolean;
  includeStreamUsage: boolean;
  /** Writes pause for approval instead of executing immediately. */
  approveWrites: boolean;
  /** Attached to pending approvals so the UI can recover them after a reload. */
  conversationId?: string;
  /** Nested agents get read-only tools and cannot spawn further subagents. */
  allowSubagent?: boolean;
  /** SubQ prompt_cache_key: stable across turns of the same prefix. */
  cacheKey?: string;
  /** Fields a provider has already rejected in this request. */
  downgraded: Set<string>;
  locale: Locale;
  maxTokens?: number;
  emit: AgentEmit;
};

/**
 * The agent loop shared by the JSON and SSE paths. History grows monotonically:
 * every tool round is appended to the wire and returned for the next request.
 */
export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  let wire: unknown[] = options.messages;
  let usage = emptyUsage();
  let toolChars = 0;
  const toolEvents: ToolEvent[] = [];
  const wireTurns: HistoryTurn[] = [];
  let todos: TodoItem[] | undefined;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const lastRound = round === MAX_TOOL_ROUNDS;
    const payload: Record<string, unknown> = { model: options.model, messages: wire };
    if (options.tools.length > 0) {
      payload.tools = options.tools;
      payload.tool_choice = lastRound ? "none" : "auto";
    }
    if (options.effort && options.sendEffort) {
      payload.reasoning_effort = options.effort;
    }
    if (options.cacheKey) payload.prompt_cache_key = options.cacheKey;
    if (options.maxTokens) payload.max_tokens = options.maxTokens;

    let content = "";
    let reasoning = "";
    let truncated = false;
    const calls = new Map<number, AccumulatedCall>();

    if (options.stream) {
      const completion = await callWithDowngrade(
        {
          ...payload,
          stream: true,
          ...(options.includeStreamUsage
            ? { stream_options: { include_usage: true } }
            : {}),
        },
        (next) =>
          options.client.chat.completions.create(next as never, {
            signal: options.signal,
          }),
        options.downgraded,
      );
      for await (const chunk of completion as unknown as AsyncIterable<{
        choices?: { delta?: StreamDelta; finish_reason?: string | null }[];
        usage?: Parameters<typeof mapUsage>[0];
      }>) {
        const delta = chunk.choices?.[0]?.delta;
        if (delta?.reasoning) {
          reasoning += delta.reasoning;
          options.emit.reasoning(delta.reasoning);
        }
        if (delta?.content) {
          content += delta.content;
          options.emit.content(delta.content);
        }
        if (chunk.choices?.[0]?.finish_reason === "length") truncated = true;
        for (const call of delta?.tool_calls ?? []) {
          const slot = calls.get(call.index) ?? { id: "", name: "", arguments: "" };
          if (call.id) slot.id = call.id;
          if (call.function?.name) slot.name += call.function.name;
          if (call.function?.arguments) slot.arguments += call.function.arguments;
          calls.set(call.index, slot);
        }
        if (chunk.usage) usage = addUsage(usage, mapUsage(chunk.usage));
      }
    } else {
      const completion = await callWithDowngrade(
        payload,
        (next) =>
          options.client.chat.completions.create(next as never, {
            signal: options.signal,
          }),
        options.downgraded,
      );
      usage = addUsage(usage, mapUsage(completion.usage));
      truncated = completion.choices[0]?.finish_reason === "length";
      const message = completion.choices[0]?.message;
      content = message?.content ?? "";
      reasoning = extractReasoning(message) ?? "";
      (message?.tool_calls ?? []).forEach((call, index) => {
        if (!("function" in call)) return;
        calls.set(index, {
          id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
        });
      });
    }

    const ordered = [...calls.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, call]) => call)
      .filter((call) => call.id && call.name);

    if (ordered.length === 0 || lastRound) {
      return {
        answer: content.trim()
          ? content
          : truncated
            ? translate(options.locale, "agent.outputLimit")
            : toolEvents.length > 0
              ? "The model finished its local work without a written answer."
              : "The model returned an empty answer.",
        reasoning: reasoning || null,
        usage,
        toolEvents,
        wireTurns,
        truncated,
        todos,
      };
    }

    // Intermediate text belongs to the tool round, not to the final answer.
    options.emit.reset();

    const roundStart = wire.length;
    const turnsBeforeRound = wireTurns.length;
    const assistantTurn: HistoryTurn = {
      role: "assistant",
      content: content || null,
      tool_calls: ordered.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      })),
    };
    wire = [...wire, assistantTurn];
    wireTurns.push(assistantTurn);

    const writes: PendingWrite[] = [];
    const commands: PendingCommandEntry[] = [];

    for (const call of ordered) {
      let args: unknown = {};
      let parseFailed = false;
      try {
        args = JSON.parse(call.arguments || "{}");
      } catch {
        args = {};
        parseFailed = true;
      }
      const ctx = { rootPath: options.rootPath, permission: options.permission };

      if (parseFailed) {
        // Never execute a tool with silently empty arguments.
        const event: ToolEvent = {
          name: call.name,
          ok: false,
          summary: "arguments were not valid JSON; the call was skipped",
        };
        toolEvents.push(event);
        options.emit.tool(event);
        const turn: HistoryTurn = {
          role: "tool",
          tool_call_id: call.id,
          content: `ERROR: arguments were not valid JSON. Re-issue the call.`,
        };
        wire = [...wire, turn];
        wireTurns.push(turn);
        continue;
      }

      if (call.name === "todo_write") {
        const parsed = parseTodos(args);
        if (!parsed.ok) {
          const turn: HistoryTurn = {
            role: "tool",
            tool_call_id: call.id,
            content: `ERROR: ${parsed.error}`,
          };
          wire = [...wire, turn];
          wireTurns.push(turn);
          continue;
        }
        todos = parsed.todos;
        const event: ToolEvent = {
          name: "todo_write",
          ok: true,
          summary: `${parsed.todos.filter((todo) => todo.status === "done").length}/${parsed.todos.length} done`,
        };
        toolEvents.push(event);
        options.emit.tool(event);
        const turn: HistoryTurn = {
          role: "tool",
          tool_call_id: call.id,
          content: `Todo list updated:\n${formatTodos(parsed.todos)}`,
        };
        wire = [...wire, turn];
        wireTurns.push(turn);
        continue;
      }

      if (call.name === "spawn_subagent" && options.allowSubagent !== false) {
        const input = args as { task?: unknown };
        const task = typeof input.task === "string" ? input.task.trim() : "";
        if (!task) {
          const turn: HistoryTurn = {
            role: "tool",
            tool_call_id: call.id,
            content: "ERROR: task is required.",
          };
          wire = [...wire, turn];
          wireTurns.push(turn);
          continue;
        }
        try {
          const sub = await runAgent({
            ...options,
            messages: [
              { role: "system", content: SUBAGENT_SYSTEM },
              { role: "user", content: task },
            ],
            tools: toolDefinitions("readonly", options.rootPath, { subagent: false }),
            permission: "readonly",
            approveWrites: false,
            allowSubagent: false,
            stream: false,
            includeStreamUsage: false,
            emit: NOOP_EMIT,
          });
          usage = addUsage(usage, sub.usage);
          const content = sub.answer.slice(0, MAX_SUBAGENT_CHARS);
          const event: ToolEvent = {
            name: "spawn_subagent",
            ok: true,
            summary: `subagent finished · ${content.length} chars`,
          };
          toolEvents.push(event);
          options.emit.tool(event);
          const turn: HistoryTurn = {
            role: "tool",
            tool_call_id: call.id,
            content,
          };
          wire = [...wire, turn];
          wireTurns.push(turn);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const event: ToolEvent = { name: "spawn_subagent", ok: false, summary: message };
          toolEvents.push(event);
          options.emit.tool(event);
          const turn: HistoryTurn = {
            role: "tool",
            tool_call_id: call.id,
            content: `ERROR: subagent failed: ${message}`,
          };
          wire = [...wire, turn];
          wireTurns.push(turn);
        }
        continue;
      }

      if (options.approveWrites && isWriteTool(call.name)) {
        const proposal = await proposeWrite(call.name, args, ctx);
        if ("error" in proposal) {
          const event: ToolEvent = {
            name: call.name,
            path: typeof (args as { path?: string }).path === "string" ? (args as { path?: string }).path : undefined,
            ok: false,
            summary: proposal.error,
          };
          toolEvents.push(event);
          options.emit.tool(event);
          const turn: HistoryTurn = {
            role: "tool",
            tool_call_id: call.id,
            content: `ERROR: ${proposal.error}`,
          };
          wire = [...wire, turn];
          wireTurns.push(turn);
          continue;
        }
        const wireIndex = wire.length;
        const placeholder: HistoryTurn = {
          role: "tool",
          tool_call_id: call.id,
          content: "PENDING_USER_APPROVAL",
        };
        wire = [...wire, placeholder];
        wireTurns.push(placeholder);
        writes.push({ ...proposal, callId: call.id, wireIndex });
        continue;
      }

      if (options.approveWrites && call.name === "run_command") {
        const input = args as { program?: unknown; args?: unknown; cwd?: unknown };
        const program = typeof input.program === "string" ? input.program : "";
        const commandArgs = Array.isArray(input.args)
          ? input.args.map((arg) => String(arg))
          : [];
        const cwd = typeof input.cwd === "string" ? input.cwd : undefined;
        const problem = commandProblem({ program, args: commandArgs });
        if (problem) {
          const event: ToolEvent = {
            name: "run_command",
            ok: false,
            summary: problem,
          };
          toolEvents.push(event);
          options.emit.tool(event);
          const turn: HistoryTurn = {
            role: "tool",
            tool_call_id: call.id,
            content: `ERROR: ${problem}`,
          };
          wire = [...wire, turn];
          wireTurns.push(turn);
          continue;
        }
        const wireIndex = wire.length;
        const placeholder: HistoryTurn = {
          role: "tool",
          tool_call_id: call.id,
          content: "PENDING_USER_APPROVAL",
        };
        wire = [...wire, placeholder];
        wireTurns.push(placeholder);
        commands.push({ callId: call.id, program, args: commandArgs, cwd, wireIndex });
        continue;
      }

      const result = await executeTool(call.name, args, ctx);
      toolEvents.push(result.event);
      options.emit.tool(result.event);

      const remaining = MAX_TOOL_CHARS - toolChars;
      const toolContent =
        result.content.length > remaining
          ? `${result.content.slice(0, Math.max(0, remaining))}\n… tool output budget exhausted`
          : result.content;
      toolChars += toolContent.length;

      const turn: HistoryTurn = {
        role: "tool",
        tool_call_id: call.id,
        content: toolContent,
      };
      wire = [...wire, turn];
      wireTurns.push(turn);
    }

    if (writes.length > 0 || commands.length > 0) {
      const roundEnd = wire.length;
      const id = createPending({
        wire: [...wire],
        roundStart,
        roundEnd,
        writes,
        commands,
        toolEvents: [...toolEvents],
        usage,
        conversationId: options.conversationId,
        rootPath: options.rootPath,
        permission: options.permission,
      });
      return {
        answer: translate(options.locale, "agent.approvalNeeded"),
        reasoning: null,
        usage,
        toolEvents,
        wireTurns: wireTurns.slice(0, turnsBeforeRound),
        todos,
        pending: {
          id,
          writes: writes.map(({ callId, name, path, diff, existed, hunks }) => ({
            callId,
            name,
            path,
            diff,
            existed,
            hunks: hunks.map(({ index, header, lines }) => ({ index, header, lines })),
          })),
          commands: commands.map(({ callId, program, args, cwd }) => ({
            callId,
            program,
            args,
            cwd,
          })),
        },
      };
    }
  }

  return {
    answer: "The model produced no final answer.",
    reasoning: null,
    usage,
    toolEvents,
    wireTurns,
  };
}

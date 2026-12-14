"use client";

import {
  localHeaders,
  requestApproveStream,
  requestChatStream,
  requestPlan,
  requestSynthesis,
} from "./client-api";
import {
  buildManifest,
  clampSelection,
  manifestTokens,
  summarizeManifest,
} from "./auto-context";
import { detectRulesFiles, estimateTokens } from "./context";
import { hashesOf } from "./context-update";
import { uid } from "./ids";
import { translate } from "./i18n";
import { toHistory } from "./messages";
import { windowHistory } from "./wire-window";
import { contextBudgetOf, contextWindowOf } from "./models";
import { parsePlan } from "./plan";
import { skillInstruction } from "./skills";
import { disabledToolNames } from "./plugins";
import { localeDirective, modePrefix } from "./prompts";
import { useSynthStore } from "./store";
import {
  type ContextMeta,
  type Locale,
  type ModelTarget,
  type PendingApproval,
  type PipelineStepId,
  type PipelineStepStatus,
  type ToolEvent,
} from "./types";
import { formatTokens } from "./usage";
import { flushActiveWorkspace } from "./workspaces";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let activeController: AbortController | null = null;

/** Abort the in-flight synthesis or chat request. */
export function cancelActiveRequest(): void {
  activeController?.abort();
}

function beginRequest(): AbortSignal {
  activeController = new AbortController();
  return activeController.signal;
}

function endRequest(): void {
  activeController = null;
}

function locale(): Locale {
  return useSynthStore.getState().language ?? "en";
}

/** Which model the next request should use, its key, and a display label. */
function currentTarget(): {
  target: ModelTarget;
  apiKey: string;
  label: string;
  id: string;
} {
  const state = useSynthStore.getState();
  if (state.activeModelId !== "subq") {
    const model = state.customModels.find((m) => m.id === state.activeModelId);
    if (model) {
      return {
        target: {
          provider: "custom",
          baseUrl: model.baseUrl,
          model: model.model,
          sendReasoningEffort: model.sendReasoningEffort,
          sendTools: model.supportsTools !== false,
        },
        apiKey: model.apiKey,
        label: model.name,
        id: model.id,
      };
    }
  }
  return {
    target: { provider: "subq", sendReasoningEffort: true, sendTools: true },
    apiKey: state.apiKey,
    label: "SubQ Savant 1.4",
    id: "subq",
  };
}

function selectedFiles() {
  const state = useSynthStore.getState();
  const selected = new Set(state.selectedPaths);
  return state.files.filter((file) => selected.has(file.path));
}

/**
 * Synthesize the selected files and persist the resulting context.
 * Returns true when a report was produced for the current workspace.
 */
export async function synthesize(): Promise<boolean> {
  const state = useSynthStore.getState();
  const files = selectedFiles();
  const target = currentTarget();

  if (files.length === 0) {
    state.setError(translate(locale(), "error.needSelection"));
    return false;
  }
  if (!target.apiKey && target.target.provider === "subq") {
    state.setError(translate(locale(), "error.needKey"));
    return false;
  }

  const window = contextWindowOf(state.customModels, state.activeModelId);
  const estimated = files.reduce((sum, file) => sum + estimateTokens(file.content), 0);
  if (estimated > window * 0.98) {
    state.setError(
      translate(locale(), "error.contextTooLarge", {
        tokens: formatTokens(estimated),
        window: formatTokens(window),
      }),
    );
    return false;
  }

  const workspaceId = state.activeWorkspaceId;
  const signal = beginRequest();
  state.setBusy("synth");
  state.setError(null);
  try {
    const result = await requestSynthesis(files, state.files.length, {
      apiKey: target.apiKey,
      effort: state.effort,
      locale: locale(),
      target: target.target,
      workspaceId,
      maxTokens: state.maxOutputTokens,
      includeRepoMap: state.plugins.repoMap,
      signal,
    });

    const store = useSynthStore.getState();
    // A different workspace became active while the model was working.
    if (store.activeWorkspaceId !== workspaceId) return false;

    const meta: ContextMeta = {
      fileCount: result.fileCount,
      totalFileCount: state.files.length,
      totalBytes: result.totalBytes,
      estimatedTokens: estimateTokens(result.contextWithRules),
      rulesFiles: result.rulesFiles,
      prefixHash: result.prefixHash,
    };

    store.setContext(result.contextWithRules, meta);
    store.setContextBaseline(hashesOf(files));
    store.setReport(result.report);
    store.setHasRules(result.hasRules);
    // A new prefix means a new conversation. Old ones are archived, not lost.
    store.archiveConversations();
    store.logUsage(result.usage, {
      kind: "synth",
      model: target.label,
      modelId: target.id,
      prefixHash: result.prefixHash,
    });
    void flushActiveWorkspace();
    return true;
  } catch (error) {
    useSynthStore
      .getState()
      .setError(
        signal.aborted
          ? translate(locale(), "error.cancelled")
          : errorMessage(error),
      );
    return false;
  } finally {
    endRequest();
    useSynthStore.getState().setBusy(null);
  }
}

/** Ask one question against the cached context prefix. */
export async function ask(
  question: string,
  options: { wire?: string } = {},
): Promise<void> {
  if (useSynthStore.getState().busy) return;
  // Fold any file changes into the conversation as an addendum first: the
  // cached prefix stays untouched, the model still sees the new content.
  if (useSynthStore.getState().context && useSynthStore.getState().files.length > 0) {
    useSynthStore.getState().mergeContextChanges();
  }
  const state = useSynthStore.getState();
  const trimmed = question.trim();
  if (!trimmed) return;
  const target = currentTarget();
  const activeLocale = locale();
  if (!target.apiKey && target.target.provider === "subq") {
    state.setError(translate(activeLocale, "error.needKey"));
    return;
  }

  const workspaceId = state.activeWorkspaceId;
  const window = contextWindowOf(state.customModels, state.activeModelId);
  const contextTokens = state.contextMeta?.estimatedTokens ?? 0;
  // Full history is kept in storage; only the wire is windowed, and the
  // omission is stated explicitly in the first turn.
  const wireBudget = Math.max(8_000, window - contextTokens - 32_000);
  const windowed = windowHistory(toHistory(state.messages), wireBudget);
  const history = windowed.omittedSegments
    ? [
        {
          role: "user" as const,
          content: translate(activeLocale, "wire.omitted", {
            count: windowed.omittedSegments,
          }),
        },
        ...windowed.turns,
      ]
    : windowed.turns;

  const prefix = `${modePrefix(state.mode)}${localeDirective(activeLocale)}`;
  const skill = skillInstruction(state.activeSkillId);
  const skillText = skill ? `${skill}\n\n` : "";
  const wire = options.wire ?? `${prefix}${skillText}${trimmed}`;
  // The route re-adds the prefix, so only the variable tail is passed along.
  const questionTail = wire.startsWith(prefix)
    ? wire.slice(prefix.length)
    : `${skillText}${trimmed}`;

  state.addMessage({
    id: uid(),
    role: "user",
    content: trimmed,
    wire,
    mode: state.mode,
    at: Date.now(),
  });

  const assistantId = uid();
  state.addMessage({
    id: assistantId,
    role: "assistant",
    content: "",
    pending: true,
    model: target.label,
    wireOmitted: windowed.omittedSegments || undefined,
    at: Date.now(),
  });

  const signal = beginRequest();
  state.setBusy("chat");
  state.setError(null);

  let content = "";
  let reasoning = "";
  let toolEvents: ToolEvent[] = [];
  let lastFlush = 0;
  let finished = false;

  const stillActive = () =>
    useSynthStore.getState().activeWorkspaceId === workspaceId;

  // Streaming deltas arrive many times per second: throttle store writes.
  const flush = (force = false) => {
    if (!stillActive()) return;
    const now = Date.now();
    if (!force && now - lastFlush < 80) return;
    lastFlush = now;
    useSynthStore.getState().updateMessage(assistantId, {
      content,
      reasoning: reasoning || undefined,
      tools: toolEvents.length > 0 ? toolEvents : undefined,
    });
  };

  try {
    await requestChatStream(
      state.context ?? "",
      history,
      questionTail,
      state.mode,
      {
        apiKey: target.apiKey,
        effort: state.effort,
        locale: activeLocale,
        target: target.target,
        workspaceId,
        maxTokens: state.maxOutputTokens,
        signal,
      },
      {
        rootPath: state.rootPath,
        permission: state.permission,
        conversationId: state.activeConversationId,
        disabledTools: disabledToolNames(state.plugins),
      },
      (event) => {
        if (event.type === "content") {
          content += event.text;
          flush();
        } else if (event.type === "reasoning") {
          reasoning += event.text;
          flush();
        } else if (event.type === "reset") {
          content = "";
          reasoning = "";
          flush(true);
        } else if (event.type === "tool") {
          toolEvents = [...toolEvents, event.event];
          flush(true);
        } else if (event.type === "done") {
          finished = true;
          if (!stillActive()) return;
          const store = useSynthStore.getState();
          store.updateMessage(assistantId, {
            content: event.answer,
            reasoning: event.reasoning ?? undefined,
            tools: event.toolEvents.length > 0 ? event.toolEvents : undefined,
            wireTurns: event.wireTurns,
            usage: event.usage,
            pending: false,
          });
          if (event.todos) store.setTodos(event.todos);
          store.logUsage(event.usage, {
            kind: "chat",
            mode: state.mode,
            model: target.label,
            modelId: target.id,
            prefixHash: event.prefixHash,
          });
        } else if (event.type === "error") {
          throw new Error(event.message);
        }
      },
    );
    if (!finished) throw new Error("The stream ended before the answer was complete.");
  } catch (error) {
    const store = useSynthStore.getState();
    if (stillActive()) {
      store.updateMessage(assistantId, {
        content:
          content ||
          (signal.aborted
            ? translate(activeLocale, "error.cancelled")
            : translate(activeLocale, "chat.failed")),
        pending: false,
        kind: signal.aborted ? "cancelled" : "error",
      });
    }
    store.setError(
      signal.aborted
        ? translate(activeLocale, "error.cancelled")
        : errorMessage(error),
    );
  } finally {
    endRequest();
    useSynthStore.getState().setBusy(null);
    void flushActiveWorkspace();
  }
}

/**
 * Re-run the last question. The store is truncated back to just before that
 * user turn, so the request is byte-identical to the original prefix and the
 * cache entry is reused instead of forked.
 */
export async function regenerateLast(): Promise<void> {
  const state = useSynthStore.getState();
  if (state.busy) return;
  const lastUser = state.messages.findLastIndex(
    (m) => m.role === "user" && m.kind !== "update",
  );
  if (lastUser < 0) return;
  const original = state.messages[lastUser];
  state.setMessages(state.messages.slice(0, lastUser));
  // Reuse the exact wire text of the original turn.
  if (original.mode) state.setMode(original.mode);
  await ask(original.content, { wire: original.wire });
}

function markStep(
  id: PipelineStepId,
  status: PipelineStepStatus,
  detail?: string,
): void {
  const pipeline = useSynthStore.getState().pipeline;
  if (!pipeline) return;
  useSynthStore.getState().setPipeline({
    ...pipeline,
    steps: pipeline.steps.map((step) =>
      step.id === id ? { ...step, status, detail } : step,
    ),
  });
}

/**
 * AI-planned context pipeline:
 *   scan/classify → plan within the window → select → read & synthesize.
 * When the repo already fits, the planning call is skipped.
 */
export async function autoSynthesize(): Promise<boolean> {
  const state = useSynthStore.getState();
  if (state.busy || (state.pipeline?.running ?? false)) return false;

  const target = currentTarget();
  if (!target.apiKey && target.target.provider === "subq") {
    state.setError(translate(locale(), "error.needKey"));
    return false;
  }
  if (state.files.length === 0) {
    state.setError(translate(locale(), "error.needFiles"));
    return false;
  }

  state.setError(null);
  const workspaceId = state.activeWorkspaceId;
  state.setPipeline({
    startedAt: Date.now(),
    running: true,
    steps: [
      { id: "scan", status: "running" },
      { id: "plan", status: "pending" },
      { id: "select", status: "pending" },
      { id: "synthesize", status: "pending" },
    ],
  });

  try {
    // Respect the user's selection: it defaults to every file.
    const manifest = buildManifest(selectedFiles());
    const total = manifestTokens(manifest);
    const groups = summarizeManifest(manifest);
    markStep(
      "scan",
      "done",
      `${manifest.length} files · ${formatTokens(total)} tok · ${groups.length} groups`,
    );

    const window = contextWindowOf(
      useSynthStore.getState().customModels,
      useSynthStore.getState().activeModelId,
    );
    const budget = contextBudgetOf(window);
    if (total <= budget) {
      markStep("plan", "skipped", "fits in one request");
      useSynthStore.getState().setSelectedPaths(manifest.map((entry) => entry.path));
      markStep("select", "done", `${manifest.length} files · ${formatTokens(total)} tok`);
    } else {
      markStep("plan", "running");
      const plan = await requestPlan(
        manifest,
        budget,
        detectRulesFiles(useSynthStore.getState().files),
        {
          apiKey: target.apiKey,
          effort: useSynthStore.getState().effort,
          locale: locale(),
          target: target.target,
          workspaceId,
          maxTokens: useSynthStore.getState().maxOutputTokens,
        },
      );
      useSynthStore.getState().logUsage(plan.usage, {
        kind: "plan",
        model: target.label,
        modelId: target.id,
      });

      // The user may have switched workspaces while the planner was running.
      if (useSynthStore.getState().activeWorkspaceId !== workspaceId) return false;

      const parsed = parsePlan(plan.text);
      if (!parsed) {
        markStep("plan", "error", "unparseable plan");
        useSynthStore.getState().setError(translate(locale(), "error.planFailed"));
        return false;
      }
      markStep(
        "plan",
        "done",
        `${parsed.keep.length} kept · ${parsed.groups.length} groups`,
      );

      // Never re-add files the planner deliberately dropped.
      const clamped = clampSelection(manifest, parsed.keep, budget, false);
      useSynthStore.getState().setSelectedPaths(clamped.selected);
      markStep(
        "select",
        "done",
        `${clamped.selected.length} files · ${formatTokens(clamped.tokens)} tok`,
      );
    }

    markStep("synthesize", "running");
    const ok = await synthesize();
    markStep("synthesize", ok ? "done" : "error", ok ? undefined : "request failed");
    return ok;
  } catch (error) {
    useSynthStore.getState().setError(errorMessage(error));
    return false;
  } finally {
    const pipeline = useSynthStore.getState().pipeline;
    if (pipeline) {
      useSynthStore.getState().setPipeline({ ...pipeline, running: false });
    }
  }
}

/**
 * Answer a paused write approval. The server applies (or rejects) the proposed
 * writes, then continues the agent loop from the stored wire state.
 */
export async function refreshPendingApprovals(): Promise<void> {
  const state = useSynthStore.getState();
  if (!state.activeConversationId) return;
  try {
    const headers = await localHeaders();
    const response = await fetch(
      `/api/pending?conversationId=${encodeURIComponent(state.activeConversationId)}`,
      { headers, cache: "no-store" },
    );
    if (!response.ok) return;
    const data = (await response.json()) as { approvals?: PendingApproval[] };
    useSynthStore
      .getState()
      .setPendingApprovals(Array.isArray(data.approvals) ? data.approvals : []);
  } catch {
    // Offline or a non-browser environment: the next poll retries.
  }
}

/**
 * Answer a paused write approval. The server applies (or rejects) the proposed
 * writes, then continues the agent loop from the stored wire state.
 */
export async function resolveApproval(
  approvalId: string,
  decision: boolean | { callId: string; approved: boolean }[],
): Promise<void> {
  const initial = useSynthStore.getState();
  if (initial.busy) return;
  const message = initial.messages.find(
    (m) => m.pendingApproval?.id === approvalId,
  );
  const pending =
    initial.pendingApprovals.find((p) => p.id === approvalId) ??
    message?.pendingApproval;
  if (!pending) return;
  const messageId = message?.id;
  const decisions = [...pending.writes, ...pending.commands].map((item) => ({
    callId: item.callId,
    approved:
      typeof decision === "boolean"
        ? decision
        : decision.find((d) => d.callId === item.callId)?.approved === true,
  }));

  const target = currentTarget();
  const activeLocale = locale();
  const workspaceId = initial.activeWorkspaceId;
  const signal = beginRequest();
  initial.setBusy("chat");
  initial.setError(null);

  let content = "";
  let reasoning = "";
  let lastFlush = 0;
  let done = false;

  const stillActive = () =>
    useSynthStore.getState().activeWorkspaceId === workspaceId;
  const flush = (force = false) => {
    if (!stillActive() || !messageId) return;
    const now = Date.now();
    if (!force && now - lastFlush < 80) return;
    lastFlush = now;
    useSynthStore.getState().updateMessage(messageId, {
      content,
      reasoning: reasoning || undefined,
    });
  };

  try {
    await requestApproveStream(
      {
        approvalId: pending.id,
        decisions,
        effort: initial.effort,
        locale: activeLocale,
        target: target.target,
        rootPath: initial.rootPath,
        permission: initial.permission,
      },
      target.apiKey,
      (event) => {
        if (event.type === "content") {
          content += event.text;
          flush();
        } else if (event.type === "reasoning") {
          reasoning += event.text;
          flush();
        } else if (event.type === "reset") {
          content = "";
          reasoning = "";
          flush(true);
        } else if (event.type === "done") {
          done = true;
          if (!stillActive()) return;
          const store = useSynthStore.getState();
          if (messageId) {
            const current = store.messages.find((m) => m.id === messageId);
            store.updateMessage(messageId, {
              content: event.answer,
              reasoning: event.reasoning ?? undefined,
              tools: [...(current?.tools ?? []), ...event.toolEvents],
              wireTurns: [...(current?.wireTurns ?? []), ...event.wireTurns],
              usage: event.usage,
              pendingApproval: event.pending,
              pending: false,
            });
          }
          store.logUsage(event.usage, {
            kind: "chat",
            mode: initial.mode,
            model: target.label,
            modelId: target.id,
          });
        } else if (event.type === "error") {
          throw new Error(event.message);
        }
      },
      signal,
    );
    if (!done) throw new Error("The stream ended before the answer was complete.");
  } catch (error) {
    const store = useSynthStore.getState();
    if (stillActive() && messageId) {
      store.updateMessage(messageId, {
        pendingApproval: undefined,
        pending: false,
        content: content || translate(activeLocale, "chat.failed"),
        kind: signal.aborted ? "cancelled" : "error",
      });
    }
    store.setError(
      signal.aborted
        ? translate(activeLocale, "error.cancelled")
        : errorMessage(error),
    );
  } finally {
    endRequest();
    useSynthStore.getState().setBusy(null);
    void flushActiveWorkspace();
    void refreshPendingApprovals();
  }
}

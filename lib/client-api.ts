"use client";

import type {
  ChatResponse,
  ChatStreamEvent,
  Effort,
  HistoryTurn,
  IngestedFile,
  Locale,
  Mode,
  ModelTarget,
  PlanResponse,
  SynthResponse,
} from "./types";

type RequestOptions = {
  apiKey: string;
  effort: Effort;
  locale: Locale;
  target: ModelTarget;
  workspaceId?: string;
  maxTokens?: number;
  includeRepoMap?: boolean;
  signal?: AbortSignal;
};

function targetFields(target: ModelTarget): Record<string, unknown> {
  return target.provider === "custom"
    ? {
        provider: "custom",
        baseUrl: target.baseUrl,
        model: target.model,
        sendReasoningEffort: target.sendReasoningEffort,
        sendTools: target.sendTools,
      }
    : { provider: "subq" };
}

let tokenPromise: Promise<string> | null = null;

/** Fetch the per-process session token once; every local API call carries it. */
async function sessionToken(): Promise<string> {
  if (!tokenPromise) {
    tokenPromise = fetch("/api/session")
      .then(async (response) => {
        if (!response.ok) throw new Error("Local session is unavailable.");
        const data = (await response.json()) as { token?: unknown };
        if (typeof data.token !== "string") {
          throw new Error("Local session is unavailable.");
        }
        return data.token;
      })
      .catch((error: unknown) => {
        tokenPromise = null;
        throw error;
      });
  }
  return tokenPromise;
}

/** Headers for direct local API calls (GET endpoints, uploads). */
export async function localHeaders(): Promise<Record<string, string>> {
  return { "x-synth-token": await sessionToken() };
}

async function post<T>(
  path: string,
  body: unknown,
  apiKey: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      // Generic key carrier; SubQ is just one of the possible providers.
      "x-model-api-key": apiKey,
      ...(await localHeaders()),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data && typeof data.error === "string"
        ? data.error
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export function requestSynthesis(
  files: IngestedFile[],
  totalFileCount: number,
  { apiKey, effort, locale, target, workspaceId, maxTokens, includeRepoMap, signal }: RequestOptions,
): Promise<SynthResponse> {
  return post<SynthResponse>(
    "/api/synth",
    {
      files: files.map(({ path, content }) => ({ path, content })),
      totalFileCount,
      effort,
      locale,
      workspaceId,
      maxTokens,
      includeRepoMap,
      ...targetFields(target),
    },
    apiKey,
    signal,
  );
}

export function requestChat(
  contextWithRules: string,
  history: HistoryTurn[],
  question: string,
  mode: Mode,
  { apiKey, effort, locale, target, signal }: RequestOptions,
  local: { rootPath: string; permission: string },
): Promise<ChatResponse> {
  return post<ChatResponse>(
    "/api/chat",
    {
      contextWithRules,
      history,
      question,
      mode,
      effort,
      locale,
      ...local,
      ...targetFields(target),
    },
    apiKey,
    signal,
  );
}

export function requestPlan(
  manifest: { path: string; tokens: number; bytes: number; group: string }[],
  budget: number,
  rules: string[],
  { apiKey, effort, locale, target, workspaceId, maxTokens }: RequestOptions,
): Promise<PlanResponse> {
  return post<PlanResponse>(
    "/api/plan",
    { manifest, budget, rules, effort, locale, workspaceId, maxTokens, ...targetFields(target) },
    apiKey,
  );
}

/** Shared SSE POST: parse `data:` frames into typed events. */
async function streamPost(
  path: string,
  body: unknown,
  apiKey: string,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(path, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-model-api-key": apiKey,
      ...(await localHeaders()),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(
      data && typeof data.error === "string"
        ? data.error
        : `Request failed (${response.status})`,
    );
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("The model endpoint returned no stream.");

  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of block.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;
        let event: ChatStreamEvent;
        try {
          event = JSON.parse(raw) as ChatStreamEvent;
        } catch {
          continue; // keep-alive or malformed frame
        }
        onEvent(event);
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
}

/**
 * Stream one chat turn. Events are `content`, `reasoning`, `reset`, `tool`,
 * `done` and `error` (see ChatStreamEvent).
 */
export function requestChatStream(
  contextWithRules: string,
  history: HistoryTurn[],
  question: string,
  mode: Mode,
  { apiKey, effort, locale, target, workspaceId, maxTokens, signal }: RequestOptions,
  local: {
    rootPath: string;
    permission: string;
    conversationId?: string;
    disabledTools?: string[];
  },
  onEvent: (event: ChatStreamEvent) => void,
): Promise<void> {
  return streamPost(
    "/api/chat",
    {
      contextWithRules,
      history,
      question,
      mode,
      effort,
      locale,
      ...local,
      workspaceId,
      maxTokens,
      ...targetFields(target),
      stream: true,
    },
    apiKey,
    onEvent,
    signal,
  );
}

/** Continue a paused write approval; the response streams like a chat turn. */
export function requestApproveStream(
  body: {
    approvalId: string;
    decisions: { callId: string; approved: boolean }[];
    effort: Effort;
    locale: Locale;
    target: ModelTarget;
    rootPath: string;
    permission: string;
  },
  apiKey: string,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamPost(
    "/api/approve",
    {
      approvalId: body.approvalId,
      decisions: body.decisions,
      effort: body.effort,
      locale: body.locale,
      rootPath: body.rootPath,
      permission: body.permission,
      ...targetFields(body.target),
      stream: true,
    },
    apiKey,
    onEvent,
    signal,
  );
}

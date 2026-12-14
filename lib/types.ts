export type Effort = "low" | "high" | "max";
export type Mode = "audit" | "ask" | "plan";
export type Locale = "en" | "zh";
export type ThemeId = "deep-space" | "paper" | "violet-hour";

/**
 * What the model may touch through local tools:
 * - readonly: read/list/search inside the workspace root only
 * - workspace: also create/edit files inside the root
 * - full: no root confinement (explicit opt-in)
 */
export type PermissionMode = "readonly" | "workspace" | "full";

export type ToolCallWire = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

/** One exact message as it went over the wire (tool rounds included). */
export type HistoryTurn = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCallWire[];
  tool_call_id?: string;
};

export type PendingCommand = {
  callId: string;
  program: string;
  args: string[];
  cwd?: string;
};

export type PendingApproval = {
  id: string;
  writes: {
    callId: string;
    name: string;
    path: string;
    diff: string;
    existed: boolean;
    hunks: { index: number; header: string; lines: string[] }[];
  }[];
  commands: PendingCommand[];
};

export type ToolEvent = {
  name: string;
  path?: string;
  ok: boolean;
  summary: string;
  /** Present for writes: the checkpoint that can restore the previous bytes. */
  checkpointId?: string;
  /** Unified diff of the change, bounded in size. */
  diff?: string;
};

/**
 * A user-configured OpenAI-compatible endpoint. "SubQ" itself is not stored
 * here: it keeps its dedicated apiKey/baseUrl settings.
 */
export type CustomModel = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** Some OpenAI-compatible servers reject the unknown reasoning_effort field. */
  sendReasoningEffort: boolean;
  /** Some servers do not implement function calling. */
  supportsTools: boolean;
  /** Prompt window in tokens (0/absent falls back to a conservative default). */
  contextWindow?: number;
  /** USD per 1M tokens; all zero means "no cost estimate". */
  priceInput?: number;
  priceCached?: number;
  priceOutput?: number;
  createdAt: number;
};

/** The wire-level description of which model a request should use. */
export type ModelTarget = {
  provider: "subq" | "custom";
  baseUrl?: string;
  model?: string;
  sendReasoningEffort: boolean;
  sendTools: boolean;
};

export type IngestedFile = {
  path: string;
  content: string;
  bytes: number;
  /** Content fingerprint, cached so change detection stays cheap. */
  hash?: string;
  /** Estimated tokens, computed once at ingest/edit time. */
  tokens?: number;
};

export type RejectedFile = {
  path: string;
  reason: string;
};

export type IngestResult = {
  files: IngestedFile[];
  rejected: RejectedFile[];
  totalBytes: number;
  overflow: boolean;
};

export type ContextMeta = {
  fileCount: number;
  /** Files in the workspace when this context was synthesized. */
  totalFileCount?: number;
  totalBytes: number;
  estimatedTokens: number;
  rulesFiles: string[];
  prefixHash: string;
};

export type Usage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
};

export type UsageRecord = Usage & {
  id: string;
  kind: "synth" | "chat" | "plan";
  mode?: Mode;
  model?: string;
  /** Which configured model produced this usage (for pricing). */
  modelId?: string;
  /** Prefix identity of the request, for the cache ledger. */
  prefixHash?: string;
  at: number;
};

export type PipelineStepId = "scan" | "plan" | "select" | "synthesize";
export type PipelineStepStatus = "pending" | "running" | "done" | "skipped" | "error";
export type PipelineStep = {
  id: PipelineStepId;
  status: PipelineStepStatus;
  detail?: string;
};
export type PipelineState = {
  steps: PipelineStep[];
  startedAt: number;
  running: boolean;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  /** "update" addendum, or a failed turn that must not be replayed. */
  kind?: "update" | "error" | "cancelled";
  content: string;
  /** Exact text sent on the wire when it differs from what the UI shows. */
  wire?: string;
  /** SubQ returns the model's reasoning separately from the answer. */
  reasoning?: string;
  /** Local tool calls executed while producing this answer. */
  tools?: ToolEvent[];
  /** Exact tool exchange, replayed on the next request so the prefix extends. */
  wireTurns?: HistoryTurn[];
  mode?: Mode;
  model?: string;
  usage?: Usage;
  /** True while the answer is still streaming in. */
  pending?: boolean;
  /** Writes waiting for the user's decision. */
  pendingApproval?: PendingApproval;
  /** Prefix identity of the request that produced this answer. */
  prefixHash?: string;
  /** Earlier exchanges left out of the wire to fit the model window. */
  wireOmitted?: number;
  /** Fields the provider rejected and that were dropped for this answer. */
  downgraded?: string[];
  /** The provider stopped at the output limit. */
  truncated?: boolean;
  at: number;
};

export type TodoItem = {
  text: string;
  status: "pending" | "in_progress" | "done";
};

export type Conversation = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  /** File hashes this conversation has already been told about. */
  mergedBaseline?: Record<string, string>;
  /** The model's current task list for this conversation. */
  todos?: TodoItem[];
  /** Belongs to an older context version: readable, not continuable. */
  archived?: boolean;
};

export type WorkspaceMeta = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  fileCount: number;
  totalBytes: number;
  estimatedTokens: number;
  hasContext: boolean;
  messageCount: number;
};

export type WorkspaceData = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  files: IngestedFile[];
  /** Files chosen for the next synthesis (the workspace may hold many more). */
  selectedPaths: string[];
  /** Folder the local tools operate on; empty means the app's own folder. */
  rootPath: string;
  context: string | null;
  contextMeta: ContextMeta | null;
  /** File hashes that the current context was synthesized from. */
  contextBaseline: Record<string, string>;
  report: string;
  conversations: Conversation[];
  activeConversationId: string;
  usageLog: UsageRecord[];
  hasRules: boolean;
};

export type SynthResponse = {
  report: string;
  contextWithRules: string;
  hasRules: boolean;
  rulesFiles: string[];
  usage: Usage;
  prefixHash: string;
  fileCount: number;
  totalBytes: number;
};

export type ChatResponse = {
  answer: string;
  reasoning: string | null;
  usage: Usage;
  toolEvents: ToolEvent[];
  wireTurns: HistoryTurn[];
};

export type ChatStreamEvent =
  | { type: "content"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "reset" }
  | { type: "tool"; event: ToolEvent }
  | {
      type: "done";
      answer: string;
      reasoning: string | null;
      usage: Usage;
      toolEvents: ToolEvent[];
      wireTurns: HistoryTurn[];
      pending?: PendingApproval;
      prefixHash?: string;
      downgraded?: string[];
      truncated?: boolean;
      todos?: TodoItem[];
    }
  | { type: "error"; message: string };

export type PlanResponse = {
  text: string;
  usage: Usage;
  budget: number;
};

export const CONTEXT_WINDOW_TOKENS = 4_000_000;

export const EFFORTS: Effort[] = ["low", "high", "max"];

export const THEME_IDS: ThemeId[] = ["deep-space", "paper", "violet-hour"];

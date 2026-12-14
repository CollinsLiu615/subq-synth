"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  advanceBaseline,
  diffContext,
  formatContextUpdate,
  hashesOf,
} from "./context-update";
import { uid } from "./ids";
import {
  defaultPlugins,
  normalizePlugins,
  type PluginId,
} from "./plugins";
import type { SkillId } from "./skills";
import type {
  ChatMessage,
  ContextMeta,
  Conversation,
  CustomModel,
  Effort,
  IngestedFile,
  Locale,
  Mode,
  PendingApproval,
  PermissionMode,
  PipelineState,
  ThemeId,
  TodoItem,
  Usage,
  UsageRecord,
  WorkspaceData,
  WorkspaceMeta,
} from "./types";

export type SynthState = {
  // persisted preferences and workspace index
  apiKey: string;
  effort: Effort;
  mode: Mode;
  language: Locale | null;
  theme: ThemeId | null;
  workspaces: WorkspaceMeta[];
  activeWorkspaceId: string;
  sidebarOpen: boolean;
  ingestOpen: boolean;
  customModels: CustomModel[];
  activeModelId: string;
  autoContext: boolean;
  activeSkillId: SkillId;
  plugins: Record<PluginId, boolean>;
  maxOutputTokens: number;

  // active workspace data (persisted per workspace in IndexedDB)
  files: IngestedFile[];
  selectedPaths: string[];
  rootPath: string;
  permission: PermissionMode;
  conversations: Conversation[];
  activeConversationId: string;
  /** Mirror of the active conversation's messages. */
  messages: ChatMessage[];
  context: string | null;
  contextMeta: ContextMeta | null;
  contextBaseline: Record<string, string>;
  report: string;
  usageLog: UsageRecord[];
  hasRules: boolean;
  fileDetailPath: string | null;
  todos: TodoItem[];
  fileDetailLine: number | null;

  // ephemeral UI
  busy: "synth" | "chat" | null;
  error: string | null;
  loadingWorkspace: boolean;
  pipeline: PipelineState | null;
  pendingApprovals: PendingApproval[];
  serverVersion: string | null;
  outdated: boolean;
  otherTabOpen: boolean;

  setApiKey: (apiKey: string) => void;
  setEffort: (effort: Effort) => void;
  setMode: (mode: Mode) => void;
  setLanguage: (language: Locale) => void;
  setTheme: (theme: ThemeId) => void;
  toggleSidebar: () => void;
  toggleIngest: () => void;

  addCustomModel: (model: CustomModel) => void;
  updateCustomModel: (model: CustomModel) => void;
  removeCustomModel: (id: string) => void;
  setActiveModelId: (id: string) => void;
  setActiveSkillId: (id: SkillId) => void;
  setPlugin: (id: PluginId, enabled: boolean) => void;
  setAutoContext: (auto: boolean) => void;
  setMaxOutputTokens: (tokens: number) => void;
  setPipeline: (pipeline: PipelineState | null) => void;
  setPendingApprovals: (approvals: PendingApproval[]) => void;

  setWorkspaces: (workspaces: WorkspaceMeta[]) => void;
  upsertWorkspaceMeta: (meta: WorkspaceMeta) => void;
  removeWorkspaceMeta: (id: string) => void;
  setActiveWorkspaceId: (id: string) => void;

  applyWorkspaceData: (data: WorkspaceData | null) => void;
  setFiles: (files: IngestedFile[]) => void;
  setSelectedPaths: (paths: string[]) => void;
  setRootPath: (path: string) => void;
  setPermission: (permission: PermissionMode) => void;
  setContext: (context: string | null, meta: ContextMeta | null) => void;
  setContextBaseline: (baseline: Record<string, string>) => void;
  archiveConversations: () => void;
  mergeContextChanges: () => number;
  setReport: (report: string) => void;
  setHasRules: (hasRules: boolean) => void;

  addMessage: (message: ChatMessage) => void;
  updateMessage: (id: string, patch: Partial<ChatMessage>) => void;
  setMessages: (messages: ChatMessage[]) => void;
  clearMessages: () => void;
  newConversation: (name: string) => void;
  ensureConversation: () => void;
  switchConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  branchConversation: (messageIndex: number, name: string) => void;
  renameConversation: (id: string, name: string) => void;

  logUsage: (
    usage: Usage,
    meta: {
      kind: UsageRecord["kind"];
      mode?: Mode;
      model?: string;
      modelId?: string;
      prefixHash?: string;
    },
  ) => void;
  setFileDetailPath: (path: string | null) => void;
  setTodos: (todos: TodoItem[]) => void;
  openFileAt: (path: string, line?: number) => void;
  setBusy: (busy: SynthState["busy"]) => void;
  setError: (error: string | null) => void;
  setLoadingWorkspace: (loading: boolean) => void;
  setServerVersion: (version: string | null) => void;
  setOutdated: (outdated: boolean) => void;
  setOtherTabOpen: (open: boolean) => void;
  resetWorkspaceData: () => void;
};

function newConversationRecord(name: string, messages: ChatMessage[] = []): Conversation {
  const now = Date.now();
  return { id: uid(), name, createdAt: now, updatedAt: now, messages };
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean || "New chat";
}

/** Keep `messages` and the active conversation in lockstep. */
function syncActive(
  state: SynthState,
  messages: ChatMessage[],
): Pick<SynthState, "messages" | "conversations"> {
  return {
    messages,
    conversations: state.conversations.map((conversation) =>
      conversation.id === state.activeConversationId
        ? {
            ...conversation,
            messages,
            updatedAt: Date.now(),
            name:
              conversation.messages.length === 0 &&
              messages[0]?.role === "user" &&
              messages[0].kind !== "update"
                ? titleFrom(messages[0].content)
                : conversation.name,
          }
        : conversation,
    ),
  };
}

/** localStorage can throw synchronously (quota, private mode): never break an action. */
const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch (error) {
      console.warn("SubQ Synth: could not persist session state", error);
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      // ignore
    }
  },
};

export const useSynthStore = create<SynthState>()(
  persist(
    (set, get) => ({
      apiKey: "",
      effort: "max",
      mode: "ask",
      language: null,
      theme: null,
      workspaces: [],
      activeWorkspaceId: "",
      sidebarOpen: true,
      ingestOpen: true,
      customModels: [],
      activeModelId: "subq",
      autoContext: true,
      activeSkillId: "none",
      plugins: defaultPlugins(),
      maxOutputTokens: 0,

      files: [],
      selectedPaths: [],
      rootPath: "",
      permission: "workspace",
      conversations: [],
      activeConversationId: "",
      messages: [],
      context: null,
      contextMeta: null,
      contextBaseline: {},
      report: "",
      usageLog: [],
      hasRules: false,
      fileDetailPath: null,
      todos: [],
      fileDetailLine: null,

      busy: null,
      error: null,
      loadingWorkspace: false,
      pipeline: null,
      pendingApprovals: [],
      serverVersion: null,
      outdated: false,
      otherTabOpen: false,

      setApiKey: (apiKey) => set({ apiKey }),
      setEffort: (effort) => set({ effort }),
      setMode: (mode) => set({ mode }),
      setLanguage: (language) => set({ language }),
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      toggleIngest: () => set((s) => ({ ingestOpen: !s.ingestOpen })),

      addCustomModel: (model) =>
        set((s) => ({ customModels: [...s.customModels, model] })),
      updateCustomModel: (model) =>
        set((s) => ({
          customModels: s.customModels.map((m) => (m.id === model.id ? model : m)),
        })),
      removeCustomModel: (id) =>
        set((s) => ({
          customModels: s.customModels.filter((m) => m.id !== id),
          activeModelId: s.activeModelId === id ? "subq" : s.activeModelId,
        })),
      setActiveModelId: (activeModelId) => set({ activeModelId }),
      setActiveSkillId: (activeSkillId) => set({ activeSkillId }),
      setPlugin: (id, enabled) =>
        set((s) => ({ plugins: { ...s.plugins, [id]: enabled } })),
      setAutoContext: (autoContext) => set({ autoContext }),
      setMaxOutputTokens: (maxOutputTokens) => set({ maxOutputTokens }),
      setPipeline: (pipeline) => set({ pipeline }),
      setPendingApprovals: (pendingApprovals) => set({ pendingApprovals }),

      setWorkspaces: (workspaces) => set({ workspaces }),
      upsertWorkspaceMeta: (meta) =>
        set((s) => {
          const exists = s.workspaces.some((w) => w.id === meta.id);
          return {
            workspaces: exists
              ? s.workspaces.map((w) => (w.id === meta.id ? meta : w))
              : [...s.workspaces, meta],
          };
        }),
      removeWorkspaceMeta: (id) =>
        set((s) => ({ workspaces: s.workspaces.filter((w) => w.id !== id) })),
      setActiveWorkspaceId: (activeWorkspaceId) => set({ activeWorkspaceId }),

      applyWorkspaceData: (data) => {
        if (!data) {
          const conversation = newConversationRecord("New chat");
          set({
            files: [],
            selectedPaths: [],
            rootPath: "",
            permission: "workspace",
            conversations: [conversation],
            activeConversationId: conversation.id,
            messages: [],
            todos: [],
            context: null,
            contextMeta: null,
            contextBaseline: {},
            report: "",
            usageLog: [],
            hasRules: false,
            fileDetailPath: null,
            fileDetailLine: null,
            error: null,
          });
          return;
        }
        // Workspaces saved before multi-conversation support carry one
        // `messages` array; fold it into a single conversation.
        const legacy = data as WorkspaceData & { messages?: ChatMessage[] };
        const conversations =
          data.conversations?.length > 0
            ? data.conversations
            : [newConversationRecord("New chat", legacy.messages ?? [])];
        const active =
          conversations.find((c) => c.id === data.activeConversationId) ??
          conversations[0];
        set({
          files: data.files,
          selectedPaths: data.selectedPaths ?? data.files.map((f) => f.path),
          rootPath: data.rootPath ?? "",
          // Permissions are never restored to an elevated session default.
          permission: "workspace",
          conversations,
          activeConversationId: active.id,
          messages: active.messages,
          todos: active.todos ?? [],
          context: data.context,
          contextMeta: data.contextMeta,
          contextBaseline: data.contextBaseline ?? {},
          report: data.report,
          usageLog: data.usageLog,
          hasRules: data.hasRules,
          fileDetailPath: null,
      fileDetailLine: null,
          error: null,
        });
      },
      setFiles: (files) =>
        set((s) => {
          const previous = new Set(s.files.map((f) => f.path));
          const present = new Set(files.map((f) => f.path));
          const selected = s.selectedPaths.filter((path) => present.has(path));
          for (const file of files) {
            if (!previous.has(file.path)) selected.push(file.path);
          }
          return { files, selectedPaths: selected };
        }),
      setSelectedPaths: (selectedPaths) => set({ selectedPaths }),
      setRootPath: (rootPath) => set({ rootPath }),
      setPermission: (permission) => set({ permission }),
      setContext: (context, contextMeta) => set({ context, contextMeta }),
      setContextBaseline: (contextBaseline) => set({ contextBaseline }),
      archiveConversations: () =>
        set((s) => {
          const conversation = newConversationRecord("New chat");
          const archived = s.conversations
            .filter((c) => c.messages.length > 0)
            .map((c) => ({ ...c, archived: true }));
          return {
            conversations: [conversation, ...archived],
            activeConversationId: conversation.id,
            messages: [],
          };
        }),
      mergeContextChanges: () => {
        const state = get();
        const active = state.conversations.find(
          (c) => c.id === state.activeConversationId,
        );
        if (!active) return 0;
        const baseline = active.mergedBaseline ?? state.contextBaseline;
        const selected = new Set(state.selectedPaths);
        const files = state.files.filter((file) => selected.has(file.path));
        const changes = diffContext(baseline, files);
        if (changes.length === 0) return 0;

        const { text, delivered } = formatContextUpdate(changes, files);
        if (delivered.length === 0) return 0;
        const message: ChatMessage = {
          id: uid(),
          role: "user",
          kind: "update",
          content: text,
          wire: text,
          at: Date.now(),
        };
        const messages = [...state.messages, message];
        set({
          messages,
          conversations: state.conversations.map((conversation) =>
            conversation.id === active.id
              ? {
                  ...conversation,
                  messages,
                  mergedBaseline: advanceBaseline(baseline, delivered, hashesOf(files)),
                  updatedAt: Date.now(),
                }
              : conversation,
          ),
        });
        return changes.length;
      },
      setReport: (report) => set({ report }),
      setHasRules: (hasRules) => set({ hasRules }),

      addMessage: (message) =>
        set((s) => syncActive(s, [...s.messages, message])),
      updateMessage: (id, patch) =>
        set((s) =>
          syncActive(
            s,
            s.messages.map((message) =>
              message.id === id ? { ...message, ...patch } : message,
            ),
          ),
        ),
      setMessages: (messages) => set((s) => syncActive(s, messages)),
      clearMessages: () => set((s) => syncActive(s, [])),
      newConversation: (name) => {
        const conversation = newConversationRecord(name);
        set((s) => ({
          conversations: [conversation, ...s.conversations],
          activeConversationId: conversation.id,
          messages: [],
          todos: [],
        }));
      },
      ensureConversation: () =>
        set((s) => {
          if (
            s.conversations.length > 0 &&
            s.conversations.some((c) => c.id === s.activeConversationId)
          ) {
            return {};
          }
          const conversation = newConversationRecord("New chat");
          return {
            conversations: [conversation],
            activeConversationId: conversation.id,
            messages: [],
          };
        }),
      switchConversation: (id) => {
        const conversation = get().conversations.find((c) => c.id === id);
        if (!conversation) return;
        set({
          activeConversationId: id,
          messages: conversation.messages,
          todos: conversation.todos ?? [],
        });
      },
      deleteConversation: (id) =>
        set((s) => {
          const remaining = s.conversations.filter((c) => c.id !== id);
          if (remaining.length === 0) {
            const conversation = newConversationRecord("New chat");
            return {
              conversations: [conversation],
              activeConversationId: conversation.id,
              messages: [],
            };
          }
          if (s.activeConversationId !== id) return { conversations: remaining };
          return {
            conversations: remaining,
            activeConversationId: remaining[0].id,
            messages: remaining[0].messages,
            todos: remaining[0].todos ?? [],
          };
        }),
      branchConversation: (messageIndex, name) => {
        const state = get();
        const current = state.conversations.find(
          (c) => c.id === state.activeConversationId,
        );
        if (!current) return;
        const messages = current.messages.slice(0, messageIndex + 1);
        const conversation = {
          ...newConversationRecord(name, messages),
          mergedBaseline: current.mergedBaseline,
          todos: current.todos,
        };
        set((s) => ({
          conversations: [conversation, ...s.conversations],
          activeConversationId: conversation.id,
          messages,
          todos: current.todos ?? [],
        }));
      },
      renameConversation: (id, name) =>
        set((s) => ({
          conversations: s.conversations.map((c) =>
            c.id === id ? { ...c, name, updatedAt: Date.now() } : c,
          ),
        })),

      logUsage: (usage, meta) =>
        set((s) => ({
          usageLog: [
            ...s.usageLog,
            { ...usage, id: uid(), ...meta, at: Date.now() },
          ].slice(-200),
        })),
      setFileDetailPath: (fileDetailPath) =>
        set({ fileDetailPath, fileDetailLine: null }),
      setTodos: (todos) =>
        set((s) => ({
          todos,
          conversations: s.conversations.map((conversation) =>
            conversation.id === s.activeConversationId
              ? { ...conversation, todos }
              : conversation,
          ),
        })),
      openFileAt: (fileDetailPath, fileDetailLine) =>
        set({ fileDetailPath, fileDetailLine: fileDetailLine ?? null }),
      setBusy: (busy) => set({ busy }),
      setError: (error) => set({ error }),
      setLoadingWorkspace: (loadingWorkspace) => set({ loadingWorkspace }),
      setServerVersion: (serverVersion) => set({ serverVersion }),
      setOutdated: (outdated) => set({ outdated }),
      setOtherTabOpen: (otherTabOpen) => set({ otherTabOpen }),
      resetWorkspaceData: () => {
        const conversation = newConversationRecord("New chat");
        set({
          files: [],
          selectedPaths: [],
          rootPath: "",
          permission: "workspace",
          conversations: [conversation],
          activeConversationId: conversation.id,
          messages: [],
          todos: [],
          context: null,
          contextMeta: null,
          contextBaseline: {},
          report: "",
          usageLog: [],
          hasRules: false,
          fileDetailPath: null,
      fileDetailLine: null,
          error: null,
        });
      },
    }),
    {
      name: "subq-synth",
      version: 4,
      storage:
        typeof window !== "undefined"
          ? createJSONStorage(() => safeLocalStorage)
          : undefined,
      skipHydration: true,
      partialize: (s) => ({
        apiKey: s.apiKey,
        effort: s.effort,
        mode: s.mode,
        language: s.language,
        theme: s.theme,
        workspaces: s.workspaces,
        activeWorkspaceId: s.activeWorkspaceId,
        sidebarOpen: s.sidebarOpen,
        ingestOpen: s.ingestOpen,
        customModels: s.customModels,
        activeModelId: s.activeModelId,
        autoContext: s.autoContext,
        activeSkillId: s.activeSkillId,
        maxOutputTokens: s.maxOutputTokens,
      }),
      migrate: (persisted) => {
        // Older versions had a single-session model and no custom models.
        // Keep what still makes sense; workspace data lives in IndexedDB.
        const old = (persisted ?? {}) as Record<string, unknown>;
        const rawEffort = old.effort === "medium" ? "high" : old.effort;
        const effort =
          rawEffort === "low" || rawEffort === "high" || rawEffort === "max"
            ? rawEffort
            : "max";
        return {
          apiKey: typeof old.apiKey === "string" ? old.apiKey : "",
          effort,
          mode: old.mode === "audit" ? "audit" : "ask",
          language: old.language === "zh" || old.language === "en" ? old.language : null,
          theme: typeof old.theme === "string" ? old.theme : null,
          workspaces: Array.isArray(old.workspaces) ? old.workspaces : [],
          activeWorkspaceId:
            typeof old.activeWorkspaceId === "string" ? old.activeWorkspaceId : "",
          sidebarOpen: typeof old.sidebarOpen === "boolean" ? old.sidebarOpen : true,
          ingestOpen: typeof old.ingestOpen === "boolean" ? old.ingestOpen : true,
          customModels: Array.isArray(old.customModels) ? old.customModels : [],
          activeModelId:
            typeof old.activeModelId === "string" ? old.activeModelId : "subq",
          autoContext: typeof old.autoContext === "boolean" ? old.autoContext : true,
          activeSkillId:
            typeof old.activeSkillId === "string" ? old.activeSkillId : "none",
          plugins: normalizePlugins(old.plugins),
          maxOutputTokens:
            typeof old.maxOutputTokens === "number" ? old.maxOutputTokens : 0,
        } as Partial<SynthState> as SynthState;
      },
    },
  ),
);

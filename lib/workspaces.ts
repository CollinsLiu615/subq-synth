"use client";

import {
  deleteWorkspace as idbDelete,
  loadWorkspace as idbLoad,
  saveWorkspace as idbSave,
} from "./idb";
import { uid } from "./ids";
import { translate } from "./i18n";
import { useSynthStore } from "./store";
import type { WorkspaceData, WorkspaceMeta } from "./types";

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let suspended = false;
let switching = false;

export function workspaceMetaFrom(data: WorkspaceData): WorkspaceMeta {
  return {
    id: data.id,
    name: data.name,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    fileCount: data.files.length,
    totalBytes: data.files.reduce((sum, file) => sum + file.bytes, 0),
    estimatedTokens: data.contextMeta?.estimatedTokens ?? 0,
    hasContext: Boolean(data.context),
    messageCount: data.conversations.reduce(
      (sum, conversation) => sum + conversation.messages.length,
      0,
    ),
  };
}

export function snapshotActiveWorkspace(): WorkspaceData | null {
  const state = useSynthStore.getState();
  const meta = state.workspaces.find((w) => w.id === state.activeWorkspaceId);
  if (!meta) return null;
  return {
    id: meta.id,
    name: meta.name,
    createdAt: meta.createdAt,
    updatedAt: Date.now(),
    files: state.files,
    selectedPaths: state.selectedPaths,
    rootPath: state.rootPath,
    context: state.context,
    contextMeta: state.contextMeta,
    contextBaseline: state.contextBaseline,
    report: state.report,
    conversations: state.conversations,
    activeConversationId: state.activeConversationId,
    usageLog: state.usageLog,
    hasRules: state.hasRules,
  };
}

/** Write the active workspace (files + context + transcript) to IndexedDB. */
export async function flushActiveWorkspace(force = false): Promise<void> {
  if (suspended && !force) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const data = snapshotActiveWorkspace();
  if (!data) return;
  useSynthStore.getState().upsertWorkspaceMeta(workspaceMetaFrom(data));
  try {
    await idbSave(data);
  } catch (error) {
    console.warn("SubQ Synth: workspace save failed", error);
  }
}

/** Debounced autosave of the active workspace + flush when the tab hides. */
export function initWorkspaceAutosave(): () => void {
  const unsubscribe = useSynthStore.subscribe((state, previous) => {
    if (suspended) return;
    if (state.activeWorkspaceId !== previous.activeWorkspaceId) return;
    const changed =
      state.files !== previous.files ||
      state.selectedPaths !== previous.selectedPaths ||
      state.rootPath !== previous.rootPath ||
      state.conversations !== previous.conversations ||
      state.activeConversationId !== previous.activeConversationId ||
      state.context !== previous.context ||
      state.contextBaseline !== previous.contextBaseline ||
      state.contextMeta !== previous.contextMeta ||
      state.report !== previous.report ||
      state.messages !== previous.messages ||
      state.hasRules !== previous.hasRules ||
      state.usageLog !== previous.usageLog;
    if (!changed) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void flushActiveWorkspace();
    }, 600);
  });

  const onVisibility = () => {
    if (document.visibilityState === "hidden") void flushActiveWorkspace();
  };
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisibility);
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  };
}

function buildMeta(): WorkspaceMeta {
  const state = useSynthStore.getState();
  const locale = state.language ?? "en";
  const now = Date.now();
  const meta: WorkspaceMeta = {
    id: uid(),
    name: translate(locale, "workspace.defaultName", {
      n: String(state.workspaces.length + 1).padStart(2, "0"),
    }),
    createdAt: now,
    updatedAt: now,
    fileCount: 0,
    totalBytes: 0,
    estimatedTokens: 0,
    hasContext: false,
    messageCount: 0,
  };
  state.upsertWorkspaceMeta(meta);
  return meta;
}

export async function switchWorkspace(id: string): Promise<void> {
  const state = useSynthStore.getState();
  if (switching || id === state.activeWorkspaceId) return;
  switching = true;
  suspended = true;
  try {
    await flushActiveWorkspace(true);
    state.setLoadingWorkspace(true);
    const data = await idbLoad(id).catch(() => null);
    const current = useSynthStore.getState();
    if (!current.workspaces.some((w) => w.id === id)) return;
    current.setActiveWorkspaceId(id);
    current.applyWorkspaceData(data);
  } finally {
    switching = false;
    suspended = false;
    useSynthStore.getState().setLoadingWorkspace(false);
  }
}

export async function createWorkspace(): Promise<void> {
  const meta = buildMeta();
  await switchWorkspace(meta.id);
}

export async function deleteWorkspace(id: string): Promise<void> {
  const remaining = useSynthStore
    .getState()
    .workspaces.filter((workspace) => workspace.id !== id);

  if (remaining.length === 0) {
    await idbDelete(id).catch(() => undefined);
    useSynthStore.getState().removeWorkspaceMeta(id);
    useSynthStore.getState().applyWorkspaceData(null);
    const meta = buildMeta();
    useSynthStore.getState().setActiveWorkspaceId(meta.id);
    return;
  }

  if (useSynthStore.getState().activeWorkspaceId === id) {
    await switchWorkspace(remaining[0].id);
  }
  await idbDelete(id).catch(() => undefined);
  useSynthStore.getState().removeWorkspaceMeta(id);
}

export async function renameWorkspace(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const state = useSynthStore.getState();
  const meta = state.workspaces.find((workspace) => workspace.id === id);
  if (!meta) return;
  state.upsertWorkspaceMeta({ ...meta, name: trimmed, updatedAt: Date.now() });
  if (state.activeWorkspaceId === id) await flushActiveWorkspace(true);
}

/**
 * Boot the workspace layer: guarantee an active workspace synchronously, then
 * restore its data from IndexedDB (raced against a timeout by the page).
 */
export async function bootWorkspaces(): Promise<void> {
  const state = useSynthStore.getState();
  if (state.workspaces.length === 0) {
    const meta = buildMeta();
    useSynthStore.getState().setActiveWorkspaceId(meta.id);
  } else if (!state.workspaces.some((w) => w.id === state.activeWorkspaceId)) {
    useSynthStore.getState().setActiveWorkspaceId(state.workspaces[0].id);
  }

  const id = useSynthStore.getState().activeWorkspaceId;
  // A fresh workspace starts with one empty conversation.
  useSynthStore.getState().ensureConversation();
  try {
    const data = await idbLoad(id);
    if (data && useSynthStore.getState().activeWorkspaceId === id) {
      useSynthStore.getState().applyWorkspaceData(data);
    }
  } catch (error) {
    console.warn("SubQ Synth: workspace restore failed", error);
  }
}

/** Drop every stored workspace (used by tests and a future reset action). */
export async function deleteAllWorkspaces(): Promise<void> {
  const ids = useSynthStore.getState().workspaces.map((workspace) => workspace.id);
  for (const id of ids) {
    await idbDelete(id).catch(() => undefined);
  }
  useSynthStore.getState().setWorkspaces([]);
  useSynthStore.getState().applyWorkspaceData(null);
}

/** Import a validated bundle as a new workspace and switch to it. */
export async function importWorkspace(data: WorkspaceData): Promise<void> {
  const meta = workspaceMetaFrom(data);
  useSynthStore.getState().upsertWorkspaceMeta(meta);
  try {
    await idbSave(data);
  } catch (error) {
    console.warn("SubQ Synth: imported workspace could not be stored", error);
  }
  await switchWorkspace(meta.id);
}

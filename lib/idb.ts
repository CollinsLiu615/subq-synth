"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  ContextMeta,
  Conversation,
  IngestedFile,
  UsageRecord,
  WorkspaceData,
} from "./types";

const DB_NAME = "subq-synth";
const DB_VERSION = 3;
const META = "workspaces";
const FILES = "workspaceFiles";
const CONTEXT = "workspaceContext";
const CONVERSATIONS = "workspaceConversations";

/**
 * The meta record also accepts the v2 shape (a whole WorkspaceData) so old
 * browser data keeps loading; the split stores take precedence.
 */
type WorkspaceRecord = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  rootPath: string;
  report: string;
  hasRules: boolean;
  files?: IngestedFile[];
  selectedPaths?: string[];
  context?: string | null;
  contextMeta?: ContextMeta | null;
  contextBaseline?: Record<string, string>;
  conversations?: Conversation[];
  activeConversationId?: string;
  usageLog?: UsageRecord[];
};

type FilesRecord = { id: string; files: IngestedFile[]; selectedPaths: string[] };
type ContextRecord = {
  id: string;
  context: string | null;
  contextMeta: ContextMeta | null;
  contextBaseline: Record<string, string>;
};
type ConversationsRecord = {
  id: string;
  conversations: Conversation[];
  activeConversationId: string;
  usageLog: UsageRecord[];
};

interface SynthDB extends DBSchema {
  workspaces: { key: string; value: WorkspaceRecord };
  workspaceFiles: { key: string; value: FilesRecord };
  workspaceContext: { key: string; value: ContextRecord };
  workspaceConversations: { key: string; value: ConversationsRecord };
}

let dbPromise: Promise<IDBPDatabase<SynthDB>> | null = null;

function db(): Promise<IDBPDatabase<SynthDB>> {
  if (!dbPromise) {
    dbPromise = openDB<SynthDB>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(META)) {
          database.createObjectStore(META, { keyPath: "id" });
        }
        for (const name of [FILES, CONTEXT, CONVERSATIONS] as const) {
          if (!database.objectStoreNames.contains(name)) {
            database.createObjectStore(name, { keyPath: "id" });
          }
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Reference cache of what was last written, so a chat message does not rewrite
 * the multi-megabyte context and file blobs. The arrays/objects in the Zustand
 * snapshot keep their identity until they actually change.
 */
type SavedRefs = {
  files: IngestedFile[];
  selectedPaths: string[];
  context: string | null;
  contextMeta: ContextMeta | null;
  contextBaseline: Record<string, string>;
  conversations: Conversation[];
  activeConversationId: string;
  usageLog: UsageRecord[];
  meta: string;
};
const lastSaved = new Map<string, SavedRefs>();

function metaKey(record: WorkspaceRecord): string {
  return `${record.name}\u0000${record.rootPath}\u0000${record.report.length}\u0000${record.hasRules}\u0000${record.updatedAt}`;
}

export async function saveWorkspace(data: WorkspaceData): Promise<void> {
  const database = await db();
  const previous = lastSaved.get(data.id);
  const record: WorkspaceRecord = {
    id: data.id,
    name: data.name,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    rootPath: data.rootPath,
    report: data.report,
    hasRules: data.hasRules,
  };

  const tx = database.transaction([META, FILES, CONTEXT, CONVERSATIONS], "readwrite");
  const writes: Promise<unknown>[] = [tx.objectStore(META).put(record)];

  if (!previous || previous.files !== data.files || previous.selectedPaths !== data.selectedPaths) {
    writes.push(
      tx.objectStore(FILES).put({
        id: data.id,
        files: data.files,
        selectedPaths: data.selectedPaths,
      }),
    );
  }
  if (
    !previous ||
    previous.context !== data.context ||
    previous.contextMeta !== data.contextMeta ||
    previous.contextBaseline !== data.contextBaseline
  ) {
    writes.push(
      tx.objectStore(CONTEXT).put({
        id: data.id,
        context: data.context,
        contextMeta: data.contextMeta,
        contextBaseline: data.contextBaseline,
      }),
    );
  }
  if (
    !previous ||
    previous.conversations !== data.conversations ||
    previous.activeConversationId !== data.activeConversationId ||
    previous.usageLog !== data.usageLog
  ) {
    writes.push(
      tx.objectStore(CONVERSATIONS).put({
        id: data.id,
        conversations: data.conversations,
        activeConversationId: data.activeConversationId,
        usageLog: data.usageLog,
      }),
    );
  }

  await Promise.all(writes);
  await tx.done;

  lastSaved.set(data.id, {
    files: data.files,
    selectedPaths: data.selectedPaths,
    context: data.context,
    contextMeta: data.contextMeta,
    contextBaseline: data.contextBaseline,
    conversations: data.conversations,
    activeConversationId: data.activeConversationId,
    usageLog: data.usageLog,
    meta: metaKey(record),
  });
}

export async function loadWorkspace(id: string): Promise<WorkspaceData | null> {
  const database = await db();
  const [record, files, context, conversations] = await Promise.all([
    database.get(META, id),
    database.get(FILES, id),
    database.get(CONTEXT, id),
    database.get(CONVERSATIONS, id),
  ]);
  if (!record) return null;

  // v2 records carried everything in one object.
  const data: WorkspaceData = {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    rootPath: record.rootPath ?? "",
    report: record.report ?? "",
    hasRules: Boolean(record.hasRules),
    files: files?.files ?? record.files ?? [],
    selectedPaths: files?.selectedPaths ?? record.selectedPaths ?? [],
    context: context ? context.context : (record.context ?? null),
    contextMeta: context ? context.contextMeta : (record.contextMeta ?? null),
    contextBaseline: context
      ? context.contextBaseline
      : (record.contextBaseline ?? {}),
    conversations: conversations?.conversations ?? record.conversations ?? [],
    activeConversationId:
      conversations?.activeConversationId ?? record.activeConversationId ?? "",
    usageLog: conversations?.usageLog ?? record.usageLog ?? [],
  };

  // The next save only writes what actually changes.
  lastSaved.set(id, {
    files: data.files,
    selectedPaths: data.selectedPaths,
    context: data.context,
    contextMeta: data.contextMeta,
    contextBaseline: data.contextBaseline,
    conversations: data.conversations,
    activeConversationId: data.activeConversationId,
    usageLog: data.usageLog,
    meta: "",
  });
  return data;
}

export async function deleteWorkspace(id: string): Promise<void> {
  const database = await db();
  const tx = database.transaction([META, FILES, CONTEXT, CONVERSATIONS], "readwrite");
  await Promise.all([
    tx.objectStore(META).delete(id),
    tx.objectStore(FILES).delete(id),
    tx.objectStore(CONTEXT).delete(id),
    tx.objectStore(CONVERSATIONS).delete(id),
  ]);
  await tx.done;
  lastSaved.delete(id);
}

export async function listWorkspaceIds(): Promise<string[]> {
  const database = await db();
  return database.getAllKeys(META);
}

export async function clearAllWorkspaces(): Promise<void> {
  const database = await db();
  const tx = database.transaction([META, FILES, CONTEXT, CONVERSATIONS], "readwrite");
  await Promise.all([
    tx.objectStore(META).clear(),
    tx.objectStore(FILES).clear(),
    tx.objectStore(CONTEXT).clear(),
    tx.objectStore(CONVERSATIONS).clear(),
  ]);
  await tx.done;
  lastSaved.clear();
}

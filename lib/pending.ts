import { randomBytes } from "node:crypto";
import type { PendingCommand, PermissionMode, ToolEvent, Usage } from "./types";
import type { WriteProposal } from "./tools";

/**
 * In-memory store for write proposals awaiting approval. It holds the wire
 * state and the proposed content, so the client never has to echo file bytes
 * back and cannot swap them for something else.
 */
export type PendingWrite = WriteProposal & { wireIndex: number };

export type PendingCommandEntry = PendingCommand & { wireIndex: number };

export type PendingEntry = {
  id: string;
  createdAt: number;
  wire: unknown[];
  roundStart: number;
  roundEnd: number;
  writes: PendingWrite[];
  commands: PendingCommandEntry[];
  toolEvents: ToolEvent[];
  usage: Usage;
  conversationId?: string;
  /** The root and permission the proposal was made under. */
  rootPath: string;
  permission: PermissionMode;
};

const TTL_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 5;
const entries = new Map<string, PendingEntry>();

function prune(): void {
  const now = Date.now();
  for (const [id, entry] of entries) {
    if (now - entry.createdAt > TTL_MS) entries.delete(id);
  }
  while (entries.size > MAX_ENTRIES) {
    const oldest = [...entries.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!oldest) break;
    entries.delete(oldest.id);
  }
}

export function createPending(entry: Omit<PendingEntry, "id" | "createdAt">): string {
  prune();
  const id = `ap-${randomBytes(8).toString("hex")}`;
  entries.set(id, { ...entry, id, createdAt: Date.now() });
  return id;
}

export function peekPending(id: string): PendingEntry | null {
  prune();
  return entries.get(id) ?? null;
}

export function dropPending(id: string): void {
  entries.delete(id);
}

export function pendingCount(): number {
  return entries.size;
}

/** Approvals that outlive the UI state, so a stale client can still recover them. */
export function listPending(conversationId?: string): PendingEntry[] {
  prune();
  return [...entries.values()]
    .filter((entry) => !conversationId || entry.conversationId === conversationId)
    .sort((a, b) => a.createdAt - b.createdAt);
}

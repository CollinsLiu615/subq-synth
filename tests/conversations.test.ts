import { test } from "node:test";
import assert from "node:assert/strict";

test("multiple conversations per workspace stay in sync", async () => {
  // The store is client code; give it the smallest browser surface it needs.
  const memory = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = globalThis;
  g.localStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };

  const { useSynthStore } = await import("../lib/store");
  const state = () => useSynthStore.getState();

  state().applyWorkspaceData(null);
  const first = state().activeConversationId;
  assert.ok(first);

  state().addMessage({ id: "m1", role: "user", content: "hello world", at: 1 });
  assert.equal(state().messages.length, 1);
  assert.equal(state().conversations[0].messages.length, 1);
  assert.equal(state().conversations[0].name, "hello world");

  state().newConversation("second");
  assert.equal(state().messages.length, 0);
  assert.equal(state().conversations.length, 2);

  state().switchConversation(first);
  assert.equal(state().messages.length, 1);

  // Branching copies the transcript up to the chosen message into a new chat.
  state().branchConversation(0, "branch");
  assert.equal(state().messages.length, 1);
  assert.notEqual(state().activeConversationId, first);
  assert.equal(state().conversations.length, 3);

  state().deleteConversation(state().activeConversationId);
  assert.equal(state().conversations.length, 2);
  // Falls back to the first remaining conversation.
  assert.equal(state().messages.length, 0);
});

test("merging file changes appends an addendum without touching the prefix", async () => {
  const { fingerprint } = await import("../lib/context");
  const { useSynthStore } = await import("../lib/store");
  const state = () => useSynthStore.getState();

  state().applyWorkspaceData(null);
  const prefix = "<subq-synth-context>immutable</subq-synth-context>";
  state().setContext(prefix, {
    fileCount: 1,
    totalBytes: 3,
    estimatedTokens: 1,
    rulesFiles: [],
    prefixHash: "h",
  });
  state().setFiles([{ path: "a.ts", content: "one", bytes: 3 }]);
  state().setSelectedPaths(["a.ts"]);
  state().setContextBaseline({ "a.ts": fingerprint("one") });
  state().setMessages([]);

  state().setFiles([{ path: "a.ts", content: "two", bytes: 3 }]);
  assert.equal(state().mergeContextChanges(), 1);
  assert.equal(state().context, prefix);
  const update = state().messages.at(-1);
  assert.equal(update?.kind, "update");
  assert.match(update?.content ?? "", /two/);
  // The addendum advances the conversation baseline: nothing left to merge.
  assert.equal(state().mergeContextChanges(), 0);
});

test("re-synthesis archives old chats instead of deleting them", async () => {
  const { useSynthStore } = await import("../lib/store");
  const state = () => useSynthStore.getState();

  state().applyWorkspaceData(null);
  state().addMessage({ id: "m1", role: "user", content: "first audit", at: 1 });
  const before = state().activeConversationId;

  state().archiveConversations();

  assert.notEqual(state().activeConversationId, before);
  assert.equal(state().messages.length, 0);
  const archived = state().conversations.find((c) => c.id === before);
  assert.equal(archived?.archived, true);
  assert.equal(archived?.messages.length, 1);
});

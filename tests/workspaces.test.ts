import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteWorkspace, loadWorkspace, saveWorkspace } from "../lib/idb";
import { inferWorkspaceName } from "../lib/files";
import type { WorkspaceData } from "../lib/types";

function workspace(id: string): WorkspaceData {
  return {
    id,
    name: `Workspace ${id}`,
    createdAt: 1,
    updatedAt: 2,
    files: [{ path: "src/a.ts", content: "export const a = 1;\n", bytes: 21 }],
    selectedPaths: ["src/a.ts"],
    context: "<subq-synth-context>…</subq-synth-context>",
    contextBaseline: { "src/a.ts": "hash" },
    contextMeta: {
      fileCount: 1,
      totalBytes: 21,
      estimatedTokens: 6,
      rulesFiles: [],
      prefixHash: "deadbeef-1",
    },
    report: "## Report",
    rootPath: "/tmp/project",
    conversations: [
      {
        id: "c1",
        name: "hi",
        createdAt: 1,
        updatedAt: 2,
        messages: [
          { id: "m1", role: "user", content: "hi", at: 1 },
          { id: "m2", role: "assistant", content: "hello", at: 2 },
        ],
      },
    ],
    activeConversationId: "c1",
    usageLog: [],
    hasRules: false,
  };
}

test("workspaces round-trip through IndexedDB and can be deleted", async () => {
  const data = workspace("w-roundtrip");
  await saveWorkspace(data);
  assert.deepEqual(await loadWorkspace("w-roundtrip"), data);

  await deleteWorkspace("w-roundtrip");
  assert.equal(await loadWorkspace("w-roundtrip"), null);
});

test("saving the same workspace id overwrites instead of duplicating", async () => {
  const first = workspace("w-overwrite");
  await saveWorkspace(first);
  const second = { ...first, name: "renamed", report: "## New" };
  await saveWorkspace(second);
  assert.deepEqual(await loadWorkspace("w-overwrite"), second);
  await deleteWorkspace("w-overwrite");
});

test("workspace name is inferred from a dropped folder", () => {
  assert.equal(inferWorkspaceName(["repo/src/a.ts", "repo/README.md"]), "repo");
  assert.equal(inferWorkspaceName(["a.ts", "b.ts"]), null);
  assert.equal(inferWorkspaceName(["repo/a.ts", "other/b.ts"]), null);
  assert.equal(inferWorkspaceName([]), null);
});

test("v2 whole-workspace records still load after the store split", async () => {
  const { openDB } = await import("idb");
  const database = await openDB("subq-synth", 3);
  await database.put("workspaces", {
    id: "legacy",
    name: "old workspace",
    createdAt: 1,
    updatedAt: 2,
    rootPath: "",
    report: "R",
    hasRules: false,
    files: [{ path: "a.ts", content: "x", bytes: 1 }],
    selectedPaths: ["a.ts"],
    context: "CTX",
    contextMeta: null,
    contextBaseline: {},
    conversations: [],
    activeConversationId: "",
    usageLog: [],
  });
  database.close();

  const loaded = await loadWorkspace("legacy");
  assert.equal(loaded?.context, "CTX");
  assert.equal(loaded?.files[0].path, "a.ts");
  assert.deepEqual(loaded?.selectedPaths, ["a.ts"]);
  await deleteWorkspace("legacy");
});

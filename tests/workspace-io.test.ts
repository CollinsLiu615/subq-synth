import { test } from "node:test";
import assert from "node:assert/strict";
import { exportWorkspace, parseWorkspaceBundle } from "../lib/workspace-io";
import type { WorkspaceData } from "../lib/types";

const data: WorkspaceData = {
  id: "w-original",
  name: "Audit",
  createdAt: 1,
  updatedAt: 2,
  files: [{ path: "src/a.ts", content: "const a = 1;\n", bytes: 15 }],
  selectedPaths: ["src/a.ts", "missing.ts"],
  rootPath: "/tmp/project",
  context: "<subq-synth-context>…</subq-synth-context>",
  contextMeta: {
    fileCount: 1,
    totalBytes: 15,
    estimatedTokens: 5,
    rulesFiles: [],
    prefixHash: "deadbeef-1",
  },
  contextBaseline: { "src/a.ts": "hash" },
  report: "## Report",
  conversations: [
    {
      id: "c1",
      name: "first",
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

test("a workspace round-trips through export/import with a new identity", () => {
  const parsed = parseWorkspaceBundle(exportWorkspace(data));
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.notEqual(parsed.workspace.id, data.id);
  assert.match(parsed.workspace.name, /imported/);
  assert.equal(parsed.workspace.files[0].path, "src/a.ts");
  assert.equal(parsed.workspace.conversations[0].messages.length, 2);
  assert.equal(parsed.workspace.activeConversationId, "c1");
  // Selection entries that no longer exist are dropped.
  assert.deepEqual(parsed.workspace.selectedPaths, ["src/a.ts"]);
});

test("malformed bundles are rejected", () => {
  assert.equal(parseWorkspaceBundle("not json").ok, false);
  assert.equal(parseWorkspaceBundle(JSON.stringify({ format: "other" })).ok, false);
  assert.equal(
    parseWorkspaceBundle(
      JSON.stringify({ format: "subq-synth-workspace", version: 1, workspace: { name: 1 } }),
    ).ok,
    false,
  );
});

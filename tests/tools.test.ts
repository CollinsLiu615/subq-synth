import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { executeTool } from "../lib/tools";
import { restoreCheckpoint } from "../lib/checkpoints";

process.env.SUBQ_STATE_DIR = path.join(tmpdir(), "subq-tools-state");

async function tempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "subq-tools-"));
}

test("read-only mode reads but never writes", async () => {
  const root = await tempDir();
  try {
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
    const read = await executeTool(
      "read_file",
      { path: "a.ts" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(read.event.ok, true);
    assert.match(read.content, /export const a = 1/);
    assert.match(read.content, /1\t/);

    const write = await executeTool(
      "write_file",
      { path: "b.ts", content: "x" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(write.event.ok, false);
    await assert.rejects(readFile(path.join(root, "b.ts")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("workspace mode writes inside the root and refuses escapes", async () => {
  const root = await tempDir();
  try {
    const ok = await executeTool(
      "write_file",
      { path: "src/new.ts", content: "hello" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(ok.event.ok, true);
    assert.equal(await readFile(path.join(root, "src/new.ts"), "utf8"), "hello");

    const escape = await executeTool(
      "write_file",
      { path: "../escape.ts", content: "x" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(escape.event.ok, false);
    assert.match(escape.event.summary, /outside the workspace root/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("symlinks cannot smuggle reads outside the root", async () => {
  const root = await tempDir();
  const outside = await tempDir();
  try {
    await writeFile(path.join(outside, "secret.txt"), "secret");
    await symlink(outside, path.join(root, "link"));
    const read = await executeTool(
      "read_file",
      { path: "link/secret.txt" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(read.event.ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("full mode may reach outside the root", async () => {
  const root = await tempDir();
  const outside = await tempDir();
  try {
    const write = await executeTool(
      "write_file",
      { path: path.join(outside, "x.txt"), content: "ok" },
      { rootPath: root, permission: "full" },
    );
    assert.equal(write.event.ok, true);
    assert.equal(await readFile(path.join(outside, "x.txt"), "utf8"), "ok");
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("edit_file requires exactly one match", async () => {
  const root = await tempDir();
  try {
    await writeFile(path.join(root, "a.ts"), "const a = 1;\nconst b = 1;\n");
    const ambiguous = await executeTool(
      "edit_file",
      { path: "a.ts", find: "= 1", replace: "= 2" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(ambiguous.event.ok, false);

    const ok = await executeTool(
      "edit_file",
      { path: "a.ts", find: "const b = 1", replace: "const b = 2" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(ok.event.ok, true);
    assert.equal(await readFile(path.join(root, "a.ts"), "utf8"), "const a = 1;\nconst b = 2;\n");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("list and search skip ignored directories", async () => {
  const root = await tempDir();
  try {
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(root, "src", "a.ts"), "const needle = 1;\n");
    await writeFile(path.join(root, "node_modules", "pkg", "index.js"), "needle\n");

    const listed = await executeTool(
      "list_files",
      { path: ".", depth: 3 },
      { rootPath: root, permission: "readonly" },
    );
    assert.match(listed.content, /src\/a\.ts/);
    assert.ok(!listed.content.includes("node_modules"));

    const searched = await executeTool(
      "search_files",
      { query: "needle" },
      { rootPath: root, permission: "readonly" },
    );
    assert.match(searched.content, /src\/a\.ts:1/);
    assert.ok(!searched.content.includes("node_modules"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("edit_file treats the replacement as literal text", async () => {
  const root = await tempDir();
  try {
    await writeFile(path.join(root, "a.ts"), "const a = 1;\n");
    const result = await executeTool(
      "edit_file",
      { path: "a.ts", find: "= 1", replace: "= $& + 1" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(result.event.ok, true);
    assert.equal(await readFile(path.join(root, "a.ts"), "utf8"), "const a = $& + 1;\n");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("read_file refuses oversized files before reading them", async () => {
  const root = await tempDir();
  try {
    await writeFile(path.join(root, "big.txt"), "x".repeat(6 * 1024 * 1024));
    const result = await executeTool(
      "read_file",
      { path: "big.txt" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(result.event.ok, false);
    assert.match(result.event.summary, /too large/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("secret paths are refused in every permission mode", async () => {
  const root = await tempDir();
  try {
    await writeFile(path.join(root, ".env"), "TOKEN=1\n");
    const readonly = await executeTool(
      "read_file",
      { path: ".env" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(readonly.event.ok, false);
    // Full widens the path range, never the class of files.
    const full = await executeTool(
      "read_file",
      { path: ".env" },
      { rootPath: root, permission: "full" },
    );
    assert.equal(full.event.ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("search does not follow symlinked directories", async () => {
  const root = await tempDir();
  const outside = await tempDir();
  try {
    await writeFile(path.join(outside, "secret.ts"), "const needle = 1;\n");
    await symlink(outside, path.join(root, "link"));
    const result = await executeTool(
      "search_files",
      { query: "needle" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(result.event.ok, true);
    assert.match(result.content, /^0 match/);
    assert.ok(!result.content.includes("secret.ts"));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("writes carry a checkpoint and a diff that can be undone", async () => {
  const root = await tempDir();
  try {
    const result = await executeTool(
      "write_file",
      { path: "a.ts", content: "const a = 1;\n" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(result.event.ok, true);
    assert.ok(result.event.checkpointId);
    assert.match(result.event.diff ?? "", /^\+ const a = 1;$/m);

    const restored = await restoreCheckpoint(result.event.checkpointId!, root);
    assert.equal(restored.ok, true);
    await assert.rejects(readFile(path.join(root, "a.ts")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("search refuses secret-bearing files", async () => {
  const root = await tempDir();
  try {
    await writeFile(path.join(root, ".env"), "AWS_SECRET_ACCESS_KEY=AKIA-SECRET\n");
    await writeFile(path.join(root, "app.ts"), "const ok = 1;\n");
    const result = await executeTool(
      "search_files",
      { query: "AKIA" },
      { rootPath: root, permission: "readonly" },
    );
    assert.equal(result.event.ok, true);
    assert.match(result.content, /^0 match/);
    assert.ok(!result.content.includes("AKIA-SECRET"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a failed checkpoint refuses the write", async () => {
  const root = await tempDir();
  const previous = process.env.SUBQ_STATE_DIR;
  try {
    const blocker = path.join(root, "state-file");
    await writeFile(blocker, "x");
    // A file where a directory is needed: checkpoint creation must fail.
    process.env.SUBQ_STATE_DIR = blocker;
    const result = await executeTool(
      "write_file",
      { path: "a.ts", content: "x" },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(result.event.ok, false);
    await assert.rejects(readFile(path.join(root, "a.ts")));
  } finally {
    if (previous === undefined) delete process.env.SUBQ_STATE_DIR;
    else process.env.SUBQ_STATE_DIR = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test("the git tool is read-only and rejects option-like refs", async () => {
  const status = await executeTool(
    "git",
    { command: "status" },
    { rootPath: process.cwd(), permission: "readonly" },
  );
  assert.equal(status.event.ok, true);
  assert.match(status.content, /^## /m);

  const badRef = await executeTool(
    "git",
    { command: "log", ref: "--upload-pack=evil" },
    { rootPath: process.cwd(), permission: "readonly" },
  );
  assert.equal(badRef.event.ok, false);

  const unsupported = await executeTool(
    "git",
    { command: "push" },
    { rootPath: process.cwd(), permission: "readonly" },
  );
  assert.equal(unsupported.event.ok, false);
});

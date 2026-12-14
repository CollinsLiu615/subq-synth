import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runCommand } from "../lib/commands";

async function tempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "subq-cmd-"));
}

test("runs a program without a shell and returns its output", async () => {
  const root = await tempDir();
  try {
    const result = await runCommand(
      { program: "node", args: ["-e", "console.log('hello from tool')"] },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(result.ok, true);
    assert.match(result.content, /hello from tool/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("read-only mode refuses to run anything", async () => {
  const result = await runCommand(
    { program: "node", args: ["-e", "1"] },
    { rootPath: process.cwd(), permission: "readonly" },
  );
  assert.equal(result.ok, false);
  assert.match(result.content, /read-only/);
});

test("cwd cannot escape the workspace", async () => {
  const root = await tempDir();
  try {
    const result = await runCommand(
      { program: "node", args: ["-e", "1"], cwd: ".." },
      { rootPath: root, permission: "workspace" },
    );
    assert.equal(result.ok, false);
    assert.match(result.content, /outside the workspace/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("denied programs are refused", async () => {
  const result = await runCommand(
    { program: "sudo", args: ["ls"] },
    { rootPath: process.cwd(), permission: "full" },
  );
  assert.equal(result.ok, false);
  assert.match(result.content, /Refusing/);
});

test("a missing program returns a clear error", async () => {
  const result = await runCommand(
    { program: "definitely-not-a-real-binary-xyz", args: [] },
    { rootPath: process.cwd(), permission: "workspace" },
  );
  assert.equal(result.ok, false);
  assert.match(result.content, /not found/);
});

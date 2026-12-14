import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkpointFile, restoreCheckpoint } from "../lib/checkpoints";

async function tempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "subq-cp-"));
}

// Keep checkpoint state out of the real home directory during tests.
process.env.SUBQ_STATE_DIR = path.join(tmpdir(), `subq-state-${process.pid}`);

test("a checkpoint restores the previous bytes", async () => {
  const root = await tempDir();
  try {
    const file = path.join(root, "a.txt");
    await writeFile(file, "original");
    const id = await checkpointFile(file, root);
    assert.ok(id);

    await writeFile(file, "changed");
    const restored = await restoreCheckpoint(id!, root);
    assert.equal(restored.ok, true);
    assert.equal(await readFile(file, "utf8"), "original");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("restoring a checkpoint of a new file deletes it", async () => {
  const root = await tempDir();
  try {
    const file = path.join(root, "new.txt");
    const id = await checkpointFile(file, root);
    assert.ok(id);
    await writeFile(file, "created");
    await restoreCheckpoint(id!, root);
    await assert.rejects(readFile(file));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("invalid or unknown checkpoint ids are rejected", async () => {
  const root = await tempDir();
  try {
    assert.equal((await restoreCheckpoint("../../etc/passwd", root)).ok, false);
    assert.equal((await restoreCheckpoint("cp-000000000000", root)).ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { fingerprint } from "./context";

/**
 * Checkpoints make tool writes reversible. Before a write, the original bytes
 * are copied under <workspace>/.subq/checkpoints/<id>.bak with a small JSON
 * record; restoring copies them back (or deletes a file that did not exist).
 */
export type CheckpointRecord = {
  id: string;
  originalPath: string;
  backupPath: string | null;
  existed: boolean;
  createdAt: number;
};

const ID_PATTERN = /^cp-[a-f0-9]{12}$/;

/** State lives outside the user's repository (override for tests). */
function stateDir(): string {
  return process.env.SUBQ_STATE_DIR ?? path.join(homedir(), ".subq");
}

function checkpointDir(rootPath: string): string {
  const root = path.resolve(rootPath || process.cwd());
  return path.join(stateDir(), "checkpoints", fingerprint(root).split("-")[0]);
}

export async function checkpointFile(
  absolutePath: string,
  rootPath: string,
): Promise<string | null> {
  try {
    const dir = checkpointDir(rootPath);
    await fs.mkdir(dir, { recursive: true });
    const id = `cp-${randomBytes(6).toString("hex")}`;
    const stat = await fs.stat(absolutePath).catch(() => null);
    const record: CheckpointRecord = {
      id,
      originalPath: absolutePath,
      backupPath: null,
      existed: false,
      createdAt: Date.now(),
    };
    if (stat?.isFile()) {
      const backupPath = path.join(dir, `${id}.bak`);
      await fs.copyFile(absolutePath, backupPath);
      record.backupPath = backupPath;
      record.existed = true;
    }
    await fs.writeFile(path.join(dir, `${id}.json`), JSON.stringify(record), "utf8");
    return id;
  } catch (error) {
    console.warn("SubQ Synth: checkpoint failed", error);
    return null;
  }
}

export async function restoreCheckpoint(
  id: string,
  rootPath: string,
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  if (!ID_PATTERN.test(id)) return { ok: false, error: "Invalid checkpoint id." };
  const dir = checkpointDir(rootPath);
  try {
    const raw = await fs.readFile(path.join(dir, `${id}.json`), "utf8");
    const record = JSON.parse(raw) as CheckpointRecord;
    if (!record || record.id !== id || typeof record.originalPath !== "string") {
      return { ok: false, error: "Corrupt checkpoint." };
    }
    if (record.existed && record.backupPath) {
      await fs.copyFile(record.backupPath, record.originalPath);
    } else {
      await fs.rm(record.originalPath, { force: true });
    }
    return { ok: true, path: record.originalPath };
  } catch {
    return { ok: false, error: "Checkpoint not found." };
  }
}

import { promises as fs } from "node:fs";
import path from "node:path";
import { docxToText, isDocxPath } from "./docx";
import { fingerprint, estimateTokens } from "./context";
import { isIgnoredPath, MAX_TOTAL_BYTES, shouldIncludeFile } from "./files";
import { isIgnoredByGitignore, parseGitignore } from "./gitignore";
import type { IngestedFile, RejectedFile } from "./types";

export type ScanResult = {
  files: IngestedFile[];
  rejected: RejectedFile[];
  totalBytes: number;
  truncated: boolean;
};

type DiskEntry = { abs: string; rel: string; size: number };

const MAX_FILES = 20_000;
const MAX_REJECTED = 500;

async function walk(root: string, dir: string, out: DiskEntry[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const abs = path.join(dir, entry.name);
    const rel = path.relative(root, abs).split(path.sep).join("/");
    if (!rel || isIgnoredPath(rel)) continue;
    if (entry.isDirectory()) {
      await walk(root, abs, out);
      if (out.length >= MAX_FILES * 2) return;
    } else if (entry.isFile()) {
      const stat = await fs.stat(abs).catch(() => null);
      if (stat?.isFile()) out.push({ abs, rel, size: stat.size });
      if (out.length >= MAX_FILES * 2) return;
    }
  }
}

/**
 * Read a whole folder from disk with the same rules as the browser import:
 * whitelist, secret paths, ignore lists, .gitignore, size caps.
 */
export async function scanFolder(rootPath: string): Promise<ScanResult> {
  const root = path.resolve(rootPath);
  const entries: DiskEntry[] = [];
  await walk(root, root, entries);

  // .gitignore files first: their rules decide what the rest of the walk keeps.
  const gitignores: IngestedFile[] = [];
  for (const entry of entries) {
    if (path.basename(entry.rel) !== ".gitignore") continue;
    const content = await fs.readFile(entry.abs, "utf8").catch(() => "");
    if (content) {
      gitignores.push({
        path: entry.rel,
        content,
        bytes: content.length,
      });
    }
  }
  const rules = parseGitignore(gitignores);

  const files: IngestedFile[] = [];
  const rejected: RejectedFile[] = [];
  let totalBytes = 0;
  let truncated = false;

  entries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  for (const entry of entries) {
    if (files.length >= MAX_FILES) {
      truncated = true;
      break;
    }
    const reject = (reason: string) => {
      if (rejected.length < MAX_REJECTED) rejected.push({ path: entry.rel, reason });
    };

    if (isIgnoredByGitignore(rules, entry.rel)) {
      reject("ignored by .gitignore");
      continue;
    }
    const verdict = shouldIncludeFile(entry.rel, entry.size);
    if (!verdict.ok) {
      reject(verdict.reason);
      continue;
    }
    if (totalBytes + entry.size > MAX_TOTAL_BYTES) {
      truncated = true;
      break;
    }

    const content = isDocxPath(entry.rel)
      ? await fs
          .readFile(entry.abs)
          .then((buffer) =>
            docxToText(
              buffer.buffer.slice(
                buffer.byteOffset,
                buffer.byteOffset + buffer.byteLength,
              ) as ArrayBuffer,
            ),
          )
          .catch(() => null)
      : await fs.readFile(entry.abs, "utf8").catch(() => null);
    if (content === null) {
      reject("could not read file");
      continue;
    }
    if (!isDocxPath(entry.rel) && content.includes("\u0000")) {
      reject("binary content");
      continue;
    }

    const bytes = new TextEncoder().encode(content).length;
    if (totalBytes + bytes > MAX_TOTAL_BYTES) {
      truncated = true;
      break;
    }
    totalBytes += bytes;
    files.push({
      path: entry.rel,
      content,
      bytes,
      hash: fingerprint(content),
      tokens: estimateTokens(content),
    });
  }

  return { files, rejected, totalBytes, truncated };
}

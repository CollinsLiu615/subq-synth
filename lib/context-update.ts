import { fingerprint } from "./context";
import type { IngestedFile } from "./types";

export type ContextChange = {
  path: string;
  kind: "added" | "modified" | "dropped";
};

export type FileHashes = Record<string, string>;

export function hashesOf(files: IngestedFile[]): FileHashes {
  const hashes: FileHashes = {};
  for (const file of files) {
    hashes[file.path] = file.hash ?? fingerprint(file.content);
  }
  return hashes;
}

/** Compare the files behind a context against the hashes it last saw. */
export function diffContext(
  baseline: FileHashes,
  files: IngestedFile[],
): ContextChange[] {
  const current = hashesOf(files);
  const changes: ContextChange[] = [];
  for (const [path, hash] of Object.entries(current)) {
    if (!(path in baseline)) changes.push({ path, kind: "added" });
    else if (baseline[path] !== hash) changes.push({ path, kind: "modified" });
  }
  for (const path of Object.keys(baseline)) {
    if (!(path in current)) changes.push({ path, kind: "dropped" });
  }
  return changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export function pendingContextChanges(
  baseline: FileHashes,
  selectedPaths: string[],
  files: IngestedFile[],
): ContextChange[] {
  const selected = new Set(selectedPaths);
  return diffContext(baseline, files.filter((file) => selected.has(file.path)));
}

const MAX_UPDATE_CHARS = 200_000;
const MAX_FILE_CHARS = 40_000;

export type ContextUpdate = {
  text: string;
  delivered: ContextChange[];
  omitted: string[];
};

/**
 * Build the addendum message. It is appended as a normal turn: the cached
 * context prefix is untouched, so the session keeps its cache entry.
 *
 * The result says exactly which changes made it into the text. Callers must
 * only advance their baseline for `delivered`; anything in `omitted` stays
 * pending for the next merge.
 */
export function formatContextUpdate(
  changes: ContextChange[],
  files: IngestedFile[],
  options?: { maxChars?: number; maxFileChars?: number },
): ContextUpdate {
  const maxChars = options?.maxChars ?? MAX_UPDATE_CHARS;
  const maxFileChars = options?.maxFileChars ?? MAX_FILE_CHARS;
  const byPath = new Map(files.map((file) => [file.path, file]));
  const parts: string[] = [
    "[WORKSPACE UPDATE] The working set behind the context changed after synthesis. The context prefix is unchanged; this addendum is authoritative for the files it lists.",
  ];
  const delivered: ContextChange[] = [];
  const omitted: string[] = [];
  let total = parts[0].length;

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    const file = byPath.get(change.path);
    if (change.kind !== "dropped" && !file) {
      omitted.push(change.path);
      continue;
    }
    const entry =
      change.kind === "dropped"
        ? `\n--- dropped: ${change.path}`
        : `\n--- ${change.kind}: ${file!.path} (${file!.bytes} bytes)\n${
            file!.content.length > maxFileChars
              ? `${file!.content.slice(0, maxFileChars)}\n… truncated`
              : file!.content
          }`;
    if (total + entry.length > maxChars) {
      for (const rest of changes.slice(i)) omitted.push(rest.path);
      break;
    }
    parts.push(entry);
    total += entry.length;
    delivered.push(change);
  }

  if (omitted.length > 0) {
    parts.push(
      `\n… ${omitted.length} change(s) omitted (size budget); they remain pending.`,
    );
  }

  return { text: parts.join("\n"), delivered, omitted };
}

/** Advance a baseline only for changes that were actually delivered. */
export function advanceBaseline(
  baseline: FileHashes,
  delivered: ContextChange[],
  currentHashes: FileHashes,
): FileHashes {
  const next = { ...baseline };
  for (const change of delivered) {
    if (change.kind === "dropped") delete next[change.path];
    else next[change.path] = currentHashes[change.path];
  }
  return next;
}

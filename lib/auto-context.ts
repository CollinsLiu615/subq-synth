import { comparePaths, estimateTokens } from "./context";
import type { IngestedFile } from "./types";

export type ManifestEntry = {
  path: string;
  bytes: number;
  tokens: number;
  group: string;
  /** First meaningful line, so the planner sees more than a filename. */
  preview?: string;
};

export type ManifestGroup = {
  name: string;
  files: number;
  tokens: number;
};

export function groupOf(path: string): string {
  const parts = path.split("/");
  return parts.length > 1 ? parts[0] : "(root)";
}

/** Inventory used by the planner: paths, sizes and token estimates only. */
export function buildManifest(files: IngestedFile[]): ManifestEntry[] {
  return [...files]
    .sort((a, b) => comparePaths(a.path, b.path))
    .map((file) => ({
      path: file.path,
      bytes: file.bytes,
      // Ingested files already carry the estimate; only fall back to computing it.
      tokens: file.tokens ?? estimateTokens(file.content),
      group: groupOf(file.path),
      preview: firstLine(file.content),
    }));
}

function firstLine(content: string): string | undefined {
  for (const line of content.split("\n", 40)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed.slice(0, 120);
  }
  return undefined;
}

export function manifestTokens(entries: ManifestEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.tokens, 0);
}

export function summarizeManifest(entries: ManifestEntry[]): ManifestGroup[] {
  const groups = new Map<string, ManifestGroup>();
  for (const entry of entries) {
    const group = groups.get(entry.group) ?? {
      name: entry.group,
      files: 0,
      tokens: 0,
    };
    group.files += 1;
    group.tokens += entry.tokens;
    groups.set(entry.group, group);
  }
  return [...groups.values()].sort((a, b) => b.tokens - a.tokens);
}

/**
 * Turn the planner's ordered keep-list into a selection that provably fits the
 * budget. Unknown paths are ignored, over-budget entries are dropped, and any
 * remaining headroom is filled deterministically in path order (lossless: the
 * files themselves are always included verbatim).
 */
export function clampSelection(
  entries: ManifestEntry[],
  keep: string[],
  budget: number,
  fill = true,
): { selected: string[]; dropped: string[]; tokens: number } {
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  const chosen = new Set<string>();
  const selected: string[] = [];
  const dropped: string[] = [];
  let tokens = 0;

  for (const path of keep) {
    if (chosen.has(path)) continue;
    const entry = byPath.get(path);
    if (!entry) continue;
    if (tokens + entry.tokens > budget) {
      dropped.push(path);
      continue;
    }
    chosen.add(path);
    selected.push(path);
    tokens += entry.tokens;
  }

  if (fill) {
    for (const entry of [...entries].sort((a, b) => comparePaths(a.path, b.path))) {
      if (chosen.has(entry.path)) continue;
      if (tokens + entry.tokens > budget) continue;
      chosen.add(entry.path);
      selected.push(entry.path);
      tokens += entry.tokens;
    }
  }

  return { selected, dropped, tokens };
}

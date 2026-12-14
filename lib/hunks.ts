import { structuredPatch } from "diff";

export type Hunk = {
  index: number;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Unified-diff lines: " " context, "-" removed, "+" added. */
  lines: string[];
};

/** Split a change into reviewable hunks (3 lines of context, like git). */
export function buildHunks(before: string, after: string): Hunk[] {
  if (before === after) return [];
  const patch = structuredPatch("a", "b", before, after, "", "", { context: 3 });
  return patch.hunks.map((hunk, index) => ({
    index,
    // jsdiff's types declare `header`, but it is not always populated.
    header: `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
    oldStart: hunk.oldStart,
    oldLines: hunk.oldLines,
    newStart: hunk.newStart,
    newLines: hunk.newLines,
    lines: hunk.lines,
  }));
}

/**
 * Rebuild a file from its original text plus a subset of hunks. Hunks are
 * ordered and non-overlapping, so one forward pass is enough. Selecting no
 * hunks returns the original text.
 */
export function applyHunks(before: string, hunks: Hunk[], selected: number[]): string {
  const chosen = hunks.filter((hunk) => selected.includes(hunk.index));
  if (chosen.length === 0) return before;

  const oldLines = before.split("\n");
  const out: string[] = [];
  let cursor = 0;

  for (const hunk of chosen) {
    const start = hunk.oldStart - 1;
    if (start < cursor) continue; // overlapping or out of order: skip
    out.push(...oldLines.slice(cursor, start));
    for (const line of hunk.lines) {
      if (line.startsWith("+")) out.push(line.slice(1));
      else if (line.startsWith("-")) continue;
      else if (line.startsWith(" ")) out.push(line.slice(1));
      // "\\ No newline at end of file" markers carry no content.
    }
    cursor = start + hunk.oldLines;
  }

  out.push(...oldLines.slice(cursor));
  return out.join("\n");
}

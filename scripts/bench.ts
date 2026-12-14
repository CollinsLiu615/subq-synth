/**
 * Hot-path benchmarks on synthetic data. Run with `npm run bench`.
 * Numbers are machine-dependent; use them to spot regressions, not as specs.
 */
import {
  buildContextWithRules,
  estimateTokens,
  fingerprint,
  prefixFingerprint,
} from "../lib/context";
import { buildManifest, clampSelection, summarizeManifest } from "../lib/auto-context";
import { appendFiles } from "../lib/files";
import { windowHistory } from "../lib/wire-window";
import type { HistoryTurn, IngestedFile } from "../lib/types";

function time<T>(label: string, run: () => T): T {
  const started = performance.now();
  const result = run();
  const ms = performance.now() - started;
  console.log(`${label.padEnd(42)} ${ms.toFixed(1).padStart(8)} ms`);
  return result;
}

const chunk = [
  "export function handler(input: string) {",
  "  // normalize before use",
  "  const value = input.trim();",
  "  return value.length;",
  "}",
  "",
].join("\n");

const files: IngestedFile[] = [];
let totalBytes = 0;
let i = 0;
while (totalBytes < 16 * 1024 * 1024) {
  const content = chunk.repeat(80);
  files.push({
    path: `src/module-${String(i).padStart(5, "0")}.ts`,
    content,
    bytes: content.length,
    // Ingest computes this once; the manifest then reuses it.
    tokens: estimateTokens(content),
  });
  totalBytes += content.length;
  i += 1;
}
console.log(`fixture: ${files.length} files, ${(totalBytes / 1024 / 1024).toFixed(1)} MB\n`);

time("estimateTokens over 16 MB", () =>
  files.reduce((sum, file) => sum + estimateTokens(file.content), 0),
);
const manifest = time("buildManifest", () => buildManifest(files));
time("summarizeManifest", () => summarizeManifest(manifest));
const context = time("buildContextWithRules", () => buildContextWithRules(files));
time("fingerprint(context)", () => fingerprint(context));
time("prefixFingerprint(context)", () => prefixFingerprint(context));
time("clampSelection (planner keep, no fill)", () =>
  clampSelection(
    manifest,
    manifest.slice(0, 250).map((entry) => entry.path),
    3_600_000,
    false,
  ),
);

const many = Array.from({ length: 20_000 }, (_, index) => ({
  path: `flat/file-${index}.ts`,
  content: "x".repeat(200),
  bytes: 200,
}));
time("appendFiles (20k files)", () => appendFiles([], many));

const history: HistoryTurn[] = Array.from({ length: 4000 }, (_, index) => ({
  role: index % 2 === 0 ? "user" : "assistant",
  content: "x".repeat(2000),
}));
time("windowHistory (4k turns, 1M budget)", () => windowHistory(history, 1_000_000));

console.log(`\nheap used: ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(0)} MB`);

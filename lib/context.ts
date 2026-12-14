import { PRIMING_ASSISTANT, STABLE_SYSTEM } from "./prompts";
import type { IngestedFile } from "./types";

const RULE_BASENAMES = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "RULES.md",
  ".cursorrules",
  ".windsurfrules",
];

export function isRulesFile(path: string): boolean {
  const base = path.split("/").pop() ?? path;
  return RULE_BASENAMES.includes(base);
}

export function detectRulesFiles(files: IngestedFile[]): string[] {
  return files
    .map((f) => f.path)
    .filter(isRulesFile)
    .sort(comparePaths);
}

/** Locale-independent path order: serialization must not depend on the machine. */
export function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const SYMBOL =
  /^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm;
const MAX_MAP_FILES = 3000;
const MAX_MAP_CHARS = 120_000;

/**
 * A compact map of the repository (paths, sizes, exported symbols) placed at
 * the top of the context. It gives the model a navigable overview before the
 * full file bodies, which matters most on very large inputs.
 */
export function buildRepoMap(files: IngestedFile[]): string {
  const sorted = [...files].sort((a, b) => comparePaths(a.path, b.path));
  const lines: string[] = [];
  let chars = 0;
  for (const file of sorted) {
    if (lines.length >= MAX_MAP_FILES) break;
    const symbols = [...file.content.matchAll(SYMBOL)]
      .map((match) => match[1])
      .slice(0, 12);
    const line = `${file.path} (${file.bytes}b)${symbols.length ? `: ${symbols.join(", ")}` : ""}`;
    if (chars + line.length + 1 > MAX_MAP_CHARS) break;
    lines.push(line);
    chars += line.length + 1;
  }
  const omitted = sorted.length - lines.length;
  return [
    `<repo-map files="${sorted.length}" shown="${lines.length}">`,
    ...lines,
    ...(omitted > 0 ? [`… ${omitted} more file(s)`] : []),
    "</repo-map>",
  ].join("\n");
}

const CJK =
  /[\u2e80-\u9fff\u3400-\u4dbf\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

/**
 * Cheap token estimate for the budget meter. Deliberately labelled an
 * estimate in the UI: the authoritative number is `usage.prompt_tokens`
 * returned by Savant.
 */
export function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (CJK.test(ch)) cjk += 1;
    else other += 1;
  }
  return cjk + Math.ceil(other / 4);
}

/**
 * Serialize the ingested files into the immutable context prefix.
 *
 * Determinism is a hard requirement: the exact same bytes are sent for
 * synthesis and for every later question, which is what lets SubQ's prefix
 * cache hit across the whole session. Paths are sorted, rules files are moved
 * into a dedicated trailing block, and file contents are never rewritten.
 */
export function buildContextWithRules(
  files: IngestedFile[],
  options: { totalFiles?: number; includeRepoMap?: boolean } = {},
): string {
  const rules = files.filter((f) => isRulesFile(f.path));
  const code = files.filter((f) => !isRulesFile(f.path));
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const totalFiles = options.totalFiles ?? files.length;
  const body: string[] = [];

  if (options.includeRepoMap !== false) body.push(buildRepoMap(files));
  for (const file of [...code].sort((a, b) => comparePaths(a.path, b.path))) {
    body.push(`<file path="${escapeAttr(file.path)}" bytes="${file.bytes}">`);
    body.push(file.content);
    if (!file.content.endsWith("\n")) body.push("\n");
    body.push("</file>");
  }
  if (rules.length > 0) {
    body.push("<project-rules>");
    for (const file of [...rules].sort((a, b) => comparePaths(a.path, b.path))) {
      body.push(`<file path="${escapeAttr(file.path)}" bytes="${file.bytes}">`);
      body.push(file.content);
      if (!file.content.endsWith("\n")) body.push("\n");
      body.push("</file>");
    }
    body.push("</project-rules>");
  }

  // The envelope carries a nonce derived from its own body, so a file cannot
  // close the context or forge a project-rules block without changing the hash.
  const nonce = fingerprint(body.join("\n")).split("-")[0];
  return [
    `<subq-synth-context version="1" id="${nonce}" files="${files.length}" total="${totalFiles}" bytes="${totalBytes}">`,
    ...body,
    `</subq-synth-context id="${nonce}">`,
  ].join("\n");
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * FNV-1a over the UTF-16 code units plus the length. Used to display and
 * assert prefix identity on both client and server without crypto APIs.
 */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(16).padStart(8, "0")}-${text.length.toString(16)}`;
}

/**
 * Identity of the whole cached prefix, not just the repository bytes: a change
 * to the system prompt or the priming turn also forks the cache.
 */
export function prefixFingerprint(context: string): string {
  return fingerprint([STABLE_SYSTEM, context, PRIMING_ASSISTANT].join("\u0000"));
}

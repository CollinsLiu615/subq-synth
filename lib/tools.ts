import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { promisify } from "node:util";
import path from "node:path";
import { checkpointFile } from "./checkpoints";
import { buildHunks, type Hunk } from "./hunks";
import { commandLine, runCommand } from "./commands";
import { unifiedDiff } from "./diff";
import { fingerprint } from "./context";
import { isIgnoredPath, isSecretPath } from "./files";
import { fetchOutbound } from "./web";
import type { PermissionMode, ToolEvent } from "./types";

const MAX_RESULT_CHARS = 40_000;
const MAX_READ_LINES = 400;
const MAX_WRITE_CHARS = 2 * 1024 * 1024;
const MAX_LIST_ENTRIES = 400;
const MAX_SEARCH_FILES = 5000;
const MAX_SEARCH_MATCHES = 60;
const MAX_SEARCH_BYTES = 50 * 1024 * 1024;
const MAX_READ_BYTES = 5 * 1024 * 1024;
const execFileAsync = promisify(execFile);
const GIT_COMMANDS = new Set(["status", "diff", "log", "show"]);

export type ToolContext = {
  rootPath: string;
  permission: PermissionMode;
};

export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

function rootOf(ctx: ToolContext): string {
  return path.resolve(ctx.rootPath || process.cwd());
}

/**
 * Real-path containment check: a symlink inside the workspace must not be able
 * to point the model at /etc or the user's keys.
 */
async function realWithin(root: string, target: string): Promise<boolean> {
  const realRoot = await fs.realpath(root).catch(() => root);
  let probe = target;
  for (let i = 0; i < 64; i++) {
    try {
      const real = await fs.realpath(probe);
      const rel = path.relative(realRoot, real);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) return false;
      probe = parent;
    }
  }
  return false;
}

async function resolveSafe(
  requested: string,
  ctx: ToolContext,
): Promise<{ ok: true; abs: string } | { ok: false; error: string }> {
  const root = rootOf(ctx);
  const abs = path.isAbsolute(requested)
    ? path.resolve(requested)
    : path.resolve(root, requested);
  // "full" widens the path range, never the class of files: keys stay off-limits.
  if (isSecretPath(requested) || isSecretPath(abs)) {
    return { ok: false, error: `Refusing to touch a secret-bearing path: ${requested}` };
  }
  if (ctx.permission === "full") return { ok: true, abs };
  const rel = path.relative(root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    return { ok: false, error: `Path is outside the workspace root: ${requested}` };
  }
  if (!(await realWithin(root, abs))) {
    return { ok: false, error: `Path escapes the workspace root through a link: ${requested}` };
  }
  return { ok: true, abs };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function truncate(text: string, limit = MAX_RESULT_CHARS): string {
  return text.length > limit
    ? `${text.slice(0, limit)}\n… truncated (${text.length} chars total)`
    : text;
}

async function isTextFile(abs: string): Promise<boolean> {
  const handle = await fs.open(abs, "r");
  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    for (let i = 0; i < bytesRead; i++) if (buffer[i] === 0) return false;
    return true;
  } finally {
    await handle.close();
  }
}

async function walk(
  dir: string,
  base: string,
  depth: number,
  maxDepth: number,
  visit: (abs: string, rel: string, entry: import("node:fs").Dirent) => Promise<boolean>,
): Promise<boolean> {
  if (depth > maxDepth) return true;
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return true;
  }
  entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  for (const entry of entries) {
    // Never follow links: a symlink inside the root must not reach outside it.
    if (entry.isSymbolicLink()) continue;
    const abs = path.join(dir, entry.name);
    const rel = path.relative(base, abs);
    if (isIgnoredPath(rel) || entry.name === ".git" || isSecretPath(rel)) continue;
    if (!(await visit(abs, rel, entry))) return false;
    if (entry.isDirectory() && !(await walk(abs, base, depth + 1, maxDepth, visit))) {
      return false;
    }
  }
  return true;
}

async function listFiles(args: { path?: string; depth?: number }, ctx: ToolContext) {
  const resolved = await resolveSafe(args.path ?? ".", ctx);
  if (!resolved.ok) return { error: resolved.error };
  const stat = await fs.stat(resolved.abs).catch(() => null);
  if (!stat) return { error: `Not found: ${args.path ?? "."}` };
  const depth = clamp(Number(args.depth ?? 2) || 2, 1, 4);

  if (stat.isFile()) {
    return { text: `${path.relative(rootOf(ctx), resolved.abs)} (file, ${stat.size} bytes)` };
  }

  const lines: string[] = [];
  let count = 0;
  await walk(resolved.abs, resolved.abs, 0, depth, async (abs, rel, entry) => {
    if (count >= MAX_LIST_ENTRIES) return false;
    count += 1;
    if (entry.isDirectory()) {
      lines.push(`d ${rel}/`);
    } else {
      const size = await fs.stat(abs).then((s) => s.size).catch(() => 0);
      lines.push(`f ${String(size).padStart(9)} ${rel}`);
    }
    return true;
  });
  const header = `${resolved.abs === rootOf(ctx) ? "." : path.relative(rootOf(ctx), resolved.abs)} · ${count} entries${count >= MAX_LIST_ENTRIES ? " (capped)" : ""}`;
  return { text: `${header}\n${lines.join("\n")}` };
}

async function readFile(
  args: { path?: string; start_line?: number; end_line?: number },
  ctx: ToolContext,
) {
  if (!args.path) return { error: "path is required" };
  const resolved = await resolveSafe(args.path, ctx);
  if (!resolved.ok) return { error: resolved.error };
  const stat = await fs.stat(resolved.abs).catch(() => null);
  if (!stat || !stat.isFile()) return { error: `Not a file: ${args.path}` };
  if (stat.size > MAX_READ_BYTES) {
    return {
      error: `File is too large to read (${stat.size} bytes; limit 5 MB). Use search_files or read a smaller file.`,
    };
  }
  let text: string;
  if (resolved.abs.toLowerCase().endsWith(".docx")) {
    const buffer = await fs.readFile(resolved.abs);
    const arrayBuffer = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    const { docxToText } = await import("./docx");
    text = await docxToText(arrayBuffer);
  } else {
    if (!(await isTextFile(resolved.abs))) return { error: `Binary file: ${args.path}` };
    text = await fs.readFile(resolved.abs, "utf8");
  }
  const lines = text.split("\n");
  const start = clamp(Math.floor(Number(args.start_line ?? 1)) || 1, 1, lines.length);
  const end = clamp(
    Math.floor(Number(args.end_line ?? start + MAX_READ_LINES - 1)) || start,
    start,
    lines.length,
  );
  const numbered = lines
    .slice(start - 1, end)
    .map((line, index) => `${start + index}\t${line}`)
    .join("\n");
  const header = `${args.path} · lines ${start}-${end} of ${lines.length}`;
  return { text: truncate(`${header}\n${numbered}`) };
}

async function searchFiles(args: { query?: string; path?: string }, ctx: ToolContext) {
  const query = (args.query ?? "").trim();
  if (!query) return { error: "query is required" };
  const resolved = await resolveSafe(args.path ?? ".", ctx);
  if (!resolved.ok) return { error: resolved.error };
  const needle = query.toLowerCase();
  const matches: string[] = [];
  let scanned = 0;
  let scannedBytes = 0;

  await walk(resolved.abs, rootOf(ctx), 0, 20, async (abs, rel, entry) => {
    if (entry.isDirectory()) return true;
    if (matches.length >= MAX_SEARCH_MATCHES || scanned >= MAX_SEARCH_FILES) return false;
    if (scannedBytes >= MAX_SEARCH_BYTES) return false;
    scanned += 1;
    const stat = await fs.stat(abs).catch(() => null);
    if (!stat || stat.size > 1024 * 1024) return true;
    scannedBytes += stat.size;
    if (!(await isTextFile(abs))) return true;
    const text = await fs.readFile(abs, "utf8").catch(() => "");
    text.split("\n").forEach((line, index) => {
      if (matches.length < MAX_SEARCH_MATCHES && line.toLowerCase().includes(needle)) {
        matches.push(`${rel}:${index + 1}: ${line.trim().slice(0, 200)}`);
      }
    });
    return true;
  });

  return {
    text: `${matches.length} match(es) for “${query}” in ${scanned} file(s)\n${matches.join("\n")}`,
  };
}

async function gitInspect(
  args: { command?: string; path?: string; ref?: string; max_lines?: number },
  ctx: ToolContext,
) {
  const command = String(args.command ?? "status");
  if (!GIT_COMMANDS.has(command)) {
    return { error: `Unsupported git command: ${command}` };
  }
  const root = rootOf(ctx);
  const maxLines = clamp(Number(args.max_lines ?? 200) || 200, 10, 2000);
  const argv = [command];
  if (command === "status") argv.push("--porcelain=v1", "-b");
  if (command === "log") argv.push("--oneline", "-n", String(Math.min(maxLines, 100)));
  if (command === "show") argv.push("--stat", "--oneline", "-n", "1");
  if (command === "diff") argv.push("--no-color");

  const ref = typeof args.ref === "string" ? args.ref.trim() : "";
  if (ref) {
    // No option-looking refs: execFile has no shell, but git parses argv itself.
    if (ref.startsWith("-") || !/^[A-Za-z0-9._/~^@{}-]+$/.test(ref)) {
      return { error: "Invalid git ref." };
    }
    argv.push(ref);
  }

  let relPath: string | undefined;
  if (typeof args.path === "string" && args.path.trim()) {
    const resolved = await resolveSafe(args.path, ctx);
    if (!resolved.ok) return { error: resolved.error };
    relPath = path.relative(root, resolved.abs) || ".";
  }
  if (relPath) argv.push("--", relPath);

  try {
    const { stdout } = await execFileAsync("git", argv, {
      cwd: root,
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
    });
    const output = stdout.split("\n").slice(0, maxLines).join("\n").trim();
    return { text: truncate(output || "(no output)") };
  } catch (error) {
    const e = error as { stderr?: string; message?: string; code?: string };
    if (e.code === "ENOENT") return { error: "git is not installed." };
    return { error: (e.stderr || e.message || "git failed").slice(0, 2000) };
  }
}

async function writeFile(args: { path?: string; content?: string }, ctx: ToolContext) {
  if (ctx.permission === "readonly") return { error: "Write access is disabled (read-only mode)." };
  if (!args.path) return { error: "path is required" };
  const content = args.content ?? "";
  if (content.length > MAX_WRITE_CHARS) return { error: "content is too large" };
  const resolved = await resolveSafe(args.path, ctx);
  if (!resolved.ok) return { error: resolved.error };
  const stat = await fs.stat(resolved.abs).catch(() => null);
  if (stat?.isDirectory()) return { error: `Is a directory: ${args.path}` };

  const before = stat?.isFile()
    ? await fs.readFile(resolved.abs, "utf8").catch(() => "")
    : "";
  const checkpointId = await checkpointFile(resolved.abs, ctx.rootPath);
  if (!checkpointId) {
    return { error: "Could not create a checkpoint; the write was cancelled." };
  }
  await fs.mkdir(path.dirname(resolved.abs), { recursive: true });
  await writeAtomic(resolved.abs, content);
  return {
    text: `Wrote ${content.length} chars to ${args.path}`,
    summary: `${args.path} · ${content.length} chars`,
    checkpointId: checkpointId ?? undefined,
    diff: unifiedDiff(before, content),
  };
}

async function editFile(
  args: { path?: string; find?: string; replace?: string },
  ctx: ToolContext,
) {
  if (ctx.permission === "readonly") return { error: "Write access is disabled (read-only mode)." };
  if (!args.path) return { error: "path is required" };
  const find = args.find ?? "";
  if (!find) return { error: "find is required" };
  const replace = args.replace ?? "";
  if (replace.length > MAX_WRITE_CHARS) return { error: "replacement is too large" };
  const resolved = await resolveSafe(args.path, ctx);
  if (!resolved.ok) return { error: resolved.error };

  const text = await fs.readFile(resolved.abs, "utf8").catch(() => null);
  if (text === null) return { error: `Not a readable file: ${args.path}` };
  const occurrences = text.split(find).length - 1;
  if (occurrences !== 1) {
    return { error: `find must match exactly once (matched ${occurrences} times)` };
  }
  // split/join is literal: $&, $$, $' and $1 must not be interpreted.
  const next = text.split(find).join(replace);
  const checkpointId = await checkpointFile(resolved.abs, ctx.rootPath);
  if (!checkpointId) {
    return { error: "Could not create a checkpoint; the write was cancelled." };
  }
  await writeAtomic(resolved.abs, next);
  return {
    text: `Edited ${args.path}: replaced 1 occurrence (${find.length} → ${replace.length} chars)`,
    summary: `${args.path} · 1 replacement`,
    checkpointId: checkpointId ?? undefined,
    diff: unifiedDiff(text, next),
  };
}

/** Write to a sibling temp file, then rename: a crash never leaves half a file. */
async function writeAtomic(abs: string, content: string): Promise<void> {
  const temp = `${abs}.subq-tmp-${process.pid}-${Date.now().toString(36)}`;
  try {
    await fs.writeFile(temp, content, "utf8");
    await fs.rename(temp, abs);
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

function stringParam(description: string): Record<string, unknown> {
  return { type: "string", description };
}

export function toolDefinitions(
  permission: PermissionMode,
  rootPath: string,
  options: { subagent?: boolean } = {},
): ToolDefinition[] {
  const root = path.resolve(rootPath || process.cwd());
  const definitions: ToolDefinition[] = [
    {
      type: "function",
      function: {
        name: "list_files",
        description: `List files and folders under the workspace root (${root}). Ignored directories such as node_modules are skipped.`,
        parameters: {
          type: "object",
          properties: {
            path: stringParam("Relative path under the root; defaults to the root."),
            depth: { type: "number", description: "Recursion depth, 1-4 (default 2)." },
          },
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "read_file",
        description: `Read a UTF-8 text file under the workspace root (${root}), with line numbers.`,
        parameters: {
          type: "object",
          properties: {
            path: stringParam("Relative path under the root."),
            start_line: { type: "number", description: "First line (1-based)." },
            end_line: { type: "number", description: "Last line (inclusive)." },
          },
          required: ["path"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "todo_write",
        description:
          "Replace the task list shown to the user. Keep it short and update statuses as you work.",
        parameters: {
          type: "object",
          properties: {
            todos: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  text: { type: "string" },
                  status: {
                    type: "string",
                    enum: ["pending", "in_progress", "done"],
                  },
                },
                required: ["text", "status"],
                additionalProperties: false,
              },
            },
          },
          required: ["todos"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "fetch_url",
        description:
          "Fetch an http(s) URL and return its readable text (HTML is stripped). Private, link-local and metadata addresses are refused.",
        parameters: {
          type: "object",
          properties: {
            url: stringParam("Absolute http(s) URL."),
            max_chars: { type: "number", description: "Output cap, default 40000." },
          },
          required: ["url"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "git",
        description: `Inspect the git repository at the workspace root (${root}): status, diff, log or show. Read-only.`,
        parameters: {
          type: "object",
          properties: {
            command: {
              type: "string",
              enum: ["status", "diff", "log", "show"],
              description: "Which read-only git command to run.",
            },
            path: stringParam("Optional relative path to limit status/diff."),
            ref: stringParam("Optional revision (e.g. HEAD~1, main)."),
            max_lines: { type: "number", description: "Output line cap, default 200." },
          },
          required: ["command"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "search_files",
        description: `Search text files under the workspace root (${root}) for a literal string (case-insensitive).`,
        parameters: {
          type: "object",
          properties: {
            query: stringParam("Literal text to find."),
            path: stringParam("Relative directory or file to search; defaults to the root."),
          },
          required: ["query"],
          additionalProperties: false,
        },
      },
    },
  ];

  if (options.subagent !== false) {
    definitions.push({
      type: "function",
      function: {
        name: "spawn_subagent",
        description:
          "Delegate a focused investigation to a subagent with read-only local tools. It returns a concise answer with file paths; use it for broad searches while you keep the main thread.",
        parameters: {
          type: "object",
          properties: {
            task: stringParam("What the subagent should find out or verify."),
          },
          required: ["task"],
          additionalProperties: false,
        },
      },
    });
  }

  if (permission === "readonly") return definitions;

  definitions.push(
    {
      type: "function",
      function: {
        name: "run_command",
        description: `Run a program in the workspace (${root}) without a shell. Every command needs the user's approval before it runs; output is capped.`,
        parameters: {
          type: "object",
          properties: {
            program: stringParam("Executable, e.g. npm, node or git."),
            args: {
              type: "array",
              items: { type: "string" },
              description: "Arguments, one per array entry (no shell quoting).",
            },
            cwd: stringParam("Optional working directory relative to the root."),
          },
          required: ["program"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "write_file",
        description: `Create or overwrite a text file. Allowed in this session (${permission} mode). ${
          permission === "full"
            ? "Absolute paths outside the workspace root are allowed."
            : `Paths must stay inside ${root}.`
        }`,
        parameters: {
          type: "object",
          properties: {
            path: stringParam("File path."),
            content: stringParam("Full file content."),
          },
          required: ["path", "content"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edit_file",
        description: `Replace one exact occurrence of \`find\` in a file. Allowed in this session (${permission} mode). ${
          permission === "full"
            ? "Absolute paths outside the workspace root are allowed."
            : `Paths must stay inside ${root}.`
        }`,
        parameters: {
          type: "object",
          properties: {
            path: stringParam("File path."),
            find: stringParam("Exact text to replace; must match exactly once."),
            replace: stringParam("Replacement text."),
          },
          required: ["path", "find", "replace"],
          additionalProperties: false,
        },
      },
    },
  );
  return definitions;
}

export async function executeTool(
  name: string,
  args: unknown,
  ctx: ToolContext,
): Promise<{ content: string; event: ToolEvent }> {
  const input = (args ?? {}) as Record<string, unknown>;
  const displayPath = typeof input.path === "string" ? input.path : undefined;

  try {
    let result: {
      text?: string;
      error?: string;
      summary?: string;
      checkpointId?: string;
      diff?: string;
    };
    switch (name) {
      case "list_files":
        result = await listFiles(input as { path?: string; depth?: number }, ctx);
        break;
      case "read_file":
        result = await readFile(
          input as { path?: string; start_line?: number; end_line?: number },
          ctx,
        );
        break;
      case "search_files":
        result = await searchFiles(input as { query?: string; path?: string }, ctx);
        break;
      case "fetch_url": {
        const url = String(input.url ?? "");
        const maxChars = Math.min(
          Math.max(Number(input.max_chars) || 40_000, 1_000),
          200_000,
        );
        const fetched = await fetchOutbound(url, maxChars);
        result = fetched.ok
          ? { text: fetched.content, summary: `GET ${url}`.slice(0, 120) }
          : { error: fetched.content };
        break;
      }
      case "git":
        result = await gitInspect(
          input as { command?: string; path?: string; ref?: string; max_lines?: number },
          ctx,
        );
        break;
      case "run_command": {
        const request = {
          program: String(input.program ?? ""),
          args: Array.isArray(input.args) ? input.args.map((arg) => String(arg)) : [],
          cwd: typeof input.cwd === "string" ? input.cwd : undefined,
        };
        const executed = await runCommand(request, {
          rootPath: ctx.rootPath,
          permission: ctx.permission,
        });
        result = executed.ok
          ? {
              text: executed.content,
              summary: `$ ${commandLine(request)}`.slice(0, 120),
            }
          : { error: executed.content };
        break;
      }
      case "write_file":
        result = await writeFile(input as { path?: string; content?: string }, ctx);
        break;
      case "edit_file":
        result = await editFile(
          input as { path?: string; find?: string; replace?: string },
          ctx,
        );
        break;
      default:
        result = { error: `Unknown tool: ${name}` };
    }

    if (result.error) {
      return {
        content: `ERROR: ${result.error}`,
        event: { name, path: displayPath, ok: false, summary: result.error },
      };
    }
    return {
      content: result.text ?? "ok",
      event: {
        name,
        path: displayPath,
        ok: true,
        summary: result.summary ?? (result.text ?? "ok").split("\n")[0].slice(0, 120),
        checkpointId: result.checkpointId,
        diff: result.diff,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: `ERROR: ${message}`,
      event: { name, path: displayPath, ok: false, summary: message },
    };
  }
}

export function isWriteTool(name: string): boolean {
  return name === "write_file" || name === "edit_file";
}

export type WriteProposal = {
  callId: string;
  name: string;
  path: string;
  content: string;
  diff: string;
  existed: boolean;
  expectedHash: string | null;
  /** Original text, so a subset of hunks can be applied later. */
  before: string;
  hunks: Hunk[];
};

/**
 * Compute (but do not apply) a write. The returned content is what would be
 * written, the diff is for the approval UI, and expectedHash is an optimistic
 * lock so the write cannot clobber a file that changed while waiting.
 */
export async function proposeWrite(
  name: string,
  args: unknown,
  ctx: ToolContext,
): Promise<WriteProposal | { error: string }> {
  if (ctx.permission === "readonly") {
    return { error: "Write access is disabled (read-only mode)." };
  }
  const input = args as {
    path?: string;
    content?: string;
    find?: string;
    replace?: string;
  };
  if (!input.path) return { error: "path is required" };
  const resolved = await resolveSafe(input.path, ctx);
  if (!resolved.ok) return { error: resolved.error };

  const stat = await fs.stat(resolved.abs).catch(() => null);
  if (stat?.isDirectory()) return { error: `Is a directory: ${input.path}` };
  const before = stat?.isFile()
    ? await fs.readFile(resolved.abs, "utf8").catch(() => "")
    : "";

  let content: string;
  if (name === "write_file") {
    content = input.content ?? "";
    if (content.length > MAX_WRITE_CHARS) return { error: "content is too large" };
  } else {
    const find = input.find ?? "";
    if (!find) return { error: "find is required" };
    const occurrences = before.split(find).length - 1;
    if (occurrences !== 1) {
      return { error: `find must match exactly once (matched ${occurrences} times)` };
    }
    content = before.split(find).join(input.replace ?? "");
    if (content.length > MAX_WRITE_CHARS) return { error: "replacement is too large" };
  }

  const hunks = buildHunks(before, content);
  if (hunks.length === 0) return { error: "The change is empty." };

  return {
    callId: "",
    name,
    path: input.path,
    content,
    diff: unifiedDiff(before, content),
    existed: Boolean(stat?.isFile()),
    expectedHash: stat?.isFile() ? fingerprint(before) : null,
    before,
    hunks,
  };
}

/** Apply an approved proposal atomically, with a checkpoint and a hash check. */
export async function applyApprovedWrite(
  proposal: Pick<WriteProposal, "path" | "content" | "expectedHash">,
  ctx: ToolContext,
): Promise<{ ok: true; checkpointId: string | null } | { ok: false; error: string }> {
  if (ctx.permission === "readonly") {
    return { ok: false, error: "Write access is disabled (read-only mode)." };
  }
  const resolved = await resolveSafe(proposal.path, ctx);
  if (!resolved.ok) return { ok: false, error: resolved.error };

  const current = await fs.readFile(resolved.abs, "utf8").catch(() => null);
  const currentHash = current === null ? null : fingerprint(current);
  if (currentHash !== proposal.expectedHash) {
    return {
      ok: false,
      error: "The file changed after the proposal was shown; nothing was written.",
    };
  }

  const checkpointId = await checkpointFile(resolved.abs, ctx.rootPath);
  if (!checkpointId) {
    return { ok: false, error: "Could not create a checkpoint; the write was cancelled." };
  }
  await fs.mkdir(path.dirname(resolved.abs), { recursive: true });
  await writeAtomic(resolved.abs, proposal.content);
  return { ok: true, checkpointId };
}

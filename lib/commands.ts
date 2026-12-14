import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { PermissionMode } from "./types";

const execFileAsync = promisify(execFile);

const MAX_OUTPUT = 40_000;
const DEFAULT_TIMEOUT = 120_000;

/** Never worth running from a harness, even with approval. */
const DENIED = new Set([
  "sudo",
  "su",
  "shutdown",
  "reboot",
  "halt",
  "diskutil",
  "mkfs",
  "dd",
]);

export type CommandRequest = {
  program: string;
  args: string[];
  cwd?: string;
};

export function commandLine(request: CommandRequest): string {
  return [request.program, ...request.args].join(" ");
}

export function commandProblem(request: CommandRequest): string | null {
  if (!request.program.trim()) return "program is required";
  if (DENIED.has(path.basename(request.program))) {
    return `Refusing to run ${request.program}.`;
  }
  if (request.args.length > 40) return "Too many arguments.";
  if (request.args.some((arg) => arg.length > 2000)) return "Argument is too long.";
  if (request.program.length > 500) return "Program name is too long.";
  return null;
}

function truncate(text: string): string {
  return text.length > MAX_OUTPUT
    ? `${text.slice(0, MAX_OUTPUT)}\n… truncated (${text.length} chars total)`
    : text;
}

/**
 * Run a program without a shell inside the workspace root. Commands are
 * approved by the user before they get here; this adds the mechanical limits.
 */
export async function runCommand(
  request: CommandRequest,
  options: { rootPath: string; permission: PermissionMode; timeoutMs?: number },
): Promise<{ ok: boolean; content: string }> {
  if (options.permission === "readonly") {
    return { ok: false, content: "ERROR: Running commands is disabled (read-only mode)." };
  }
  const problem = commandProblem(request);
  if (problem) return { ok: false, content: `ERROR: ${problem}` };

  const root = path.resolve(options.rootPath || process.cwd());
  const cwd = request.cwd ? path.resolve(root, request.cwd) : root;
  const relative = path.relative(root, cwd);
  if (
    options.permission !== "full" &&
    (relative.startsWith("..") || path.isAbsolute(relative))
  ) {
    return { ok: false, content: "ERROR: cwd is outside the workspace root." };
  }
  const stat = await fs.stat(cwd).catch(() => null);
  if (!stat?.isDirectory()) return { ok: false, content: "ERROR: cwd is not a directory." };

  try {
    const { stdout, stderr } = await execFileAsync(request.program, request.args, {
      cwd,
      timeout: options.timeoutMs ?? DEFAULT_TIMEOUT,
      maxBuffer: 1024 * 1024,
      // Do not hand API keys in the environment to arbitrary programs.
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        LANG: process.env.LANG ?? "en_US.UTF-8",
        TERM: "dumb",
        TMPDIR: process.env.TMPDIR ?? "/tmp",
      } as unknown as NodeJS.ProcessEnv,
    });
    return { ok: true, content: truncate([stdout, stderr].filter(Boolean).join("\n")) || "(no output)" };
  } catch (error) {
    const e = error as {
      stdout?: string;
      stderr?: string;
      message?: string;
      code?: number | string;
      killed?: boolean;
    };
    if (e.code === "ENOENT") {
      return { ok: false, content: `ERROR: command not found: ${request.program}` };
    }
    const body = truncate([e.stdout, e.stderr, e.message].filter(Boolean).join("\n"));
    return {
      ok: false,
      content: `ERROR: exit ${e.code ?? "?"}${e.killed ? " (timed out)" : ""}\n${body}`,
    };
  }
}

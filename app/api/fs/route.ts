import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { guardLocalRequest } from "@/lib/guard";

export const runtime = "nodejs";

const SKIP = new Set([
  "node_modules",
  ".git",
  ".next",
  ".npm-cache",
  ".cache",
  ".venv",
  "__pycache__",
  ".DS_Store",
]);

/**
 * Read-only directory listing for the folder picker. The server is bound to
 * 127.0.0.1 by every launch script; this endpoint never reads file contents.
 */
export async function GET(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const requested = url.searchParams.get("path") ?? "";
  const abs = path.resolve(requested || process.cwd());

  try {
    const stat = await fs.stat(abs);
    if (!stat.isDirectory()) {
      return NextResponse.json({ error: "Not a directory." }, { status: 400 });
    }
    const entries = await fs.readdir(abs, { withFileTypes: true });
    const dirs = entries
      .filter((entry) => entry.isDirectory() && !SKIP.has(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 2000);

    return NextResponse.json({
      path: abs,
      parent: path.dirname(abs),
      dirs,
      home: homedir(),
      cwd: process.cwd(),
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    const message =
      code === "EACCES" || code === "EPERM"
        ? "Permission denied for this folder."
        : code === "ENOENT"
          ? "Folder does not exist."
          : "Could not list this folder.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

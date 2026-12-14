import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { jsonError, readJson, rejectOversized } from "@/lib/api";
import { guardLocalRequest } from "@/lib/guard";
import { scanFolder } from "@/lib/scan";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Read a workspace folder from disk into the browser workspace. Read-only:
 * it uses the same filters as the import path and never writes.
 */
export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as { rootPath?: unknown } | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const requested =
    typeof body.rootPath === "string" && body.rootPath.trim()
      ? body.rootPath.trim()
      : process.cwd();
  const root = path.resolve(requested.slice(0, 2000));

  const stat = await fs.stat(root).catch(() => null);
  if (!stat?.isDirectory()) return jsonError("Not a directory.", 400);

  const result = await scanFolder(root);
  return NextResponse.json({ path: root, ...result });
}

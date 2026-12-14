import { NextResponse } from "next/server";
import { jsonError, readJson, rejectOversized } from "@/lib/api";
import { restoreCheckpoint } from "@/lib/checkpoints";
import { guardLocalRequest } from "@/lib/guard";

export const runtime = "nodejs";

/** Restore the bytes saved before a tool write (the UI's Undo action). */
export async function POST(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const oversized = rejectOversized(request);
  if (oversized) return oversized;

  const body = (await readJson(request)) as { id?: unknown; rootPath?: unknown } | null;
  if (!body) return jsonError("Invalid JSON body.", 400);

  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return jsonError("id is required.", 400);
  const rootPath = typeof body.rootPath === "string" ? body.rootPath.slice(0, 2000) : "";

  const result = await restoreCheckpoint(id, rootPath);
  return result.ok
    ? NextResponse.json({ ok: true, path: result.path })
    : jsonError(result.error, 400);
}

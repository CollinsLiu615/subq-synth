import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { guardLocalRequest } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The build currently served by this process. Open tabs poll it and offer a
 * reload when a rebuild/restart replaced their bundle underneath them.
 */
export async function GET(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;
  const id = await fs
    .readFile(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8")
    .catch(() => "dev");
  return NextResponse.json({ id: id.trim() });
}

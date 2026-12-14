import { NextResponse } from "next/server";
import { guardLocalRequest, SESSION_TOKEN } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hands the per-process session token to the same-origin page. No CORS headers
 * are ever added, so a cross-origin page cannot read the response.
 */
export async function GET(request: Request) {
  const denied = guardLocalRequest(request, { requireToken: false });
  if (denied) return denied;
  return NextResponse.json({ token: SESSION_TOKEN });
}

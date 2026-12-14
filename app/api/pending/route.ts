import { NextResponse } from "next/server";
import { guardLocalRequest } from "@/lib/guard";
import { listPending } from "@/lib/pending";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pending write approvals for a conversation. The server is the source of
 * truth, so a stale client can still show the buttons after a reload.
 */
export async function GET(request: Request) {
  const denied = guardLocalRequest(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const conversationId = url.searchParams.get("conversationId") ?? undefined;
  const approvals = listPending(conversationId).map((entry) => ({
    id: entry.id,
    writes: entry.writes.map(({ callId, name, path, diff, existed }) => ({
      callId,
      name,
      path,
      diff,
      existed,
    })),
    commands: entry.commands.map(({ callId, program, args, cwd }) => ({
      callId,
      program,
      args,
      cwd,
    })),
  }));
  return NextResponse.json({ approvals });
}

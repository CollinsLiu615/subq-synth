import { randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Per-process session token. Requests must prove they come from the page this
 * server rendered, which a cross-site request cannot do (custom headers force
 * a CORS preflight that we never allow).
 */
export const SESSION_TOKEN =
  process.env.SYNTH_SESSION_TOKEN || randomBytes(32).toString("hex");

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function hostnameOf(host: string): string {
  const value = host.trim().toLowerCase();
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end >= 0 ? value.slice(0, end + 1) : value;
  }
  return value.split(":")[0];
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      LOOPBACK.has(hostnameOf(url.host))
    );
  } catch {
    return false;
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Reject anything that is not a same-origin request from the local page.
 * Returns a response to send, or null when the request is allowed.
 */
export function guardLocalRequest(
  request: Request,
  options: { requireToken?: boolean } = {},
): NextResponse | null {
  // Real HTTP requests always carry Host; fall back to the request URL so the
  // check also holds for handler-level calls.
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (!LOOPBACK.has(hostnameOf(host))) {
    return NextResponse.json({ error: "Requests must target loopback." }, { status: 403 });
  }

  const origin = request.headers.get("origin");
  if (origin && !isLoopbackOrigin(origin)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    const type = (request.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (type !== "application/json") {
      return NextResponse.json(
        { error: "Content-Type must be application/json." },
        { status: 415 },
      );
    }
  }

  if (options.requireToken !== false) {
    const token = request.headers.get("x-synth-token") ?? "";
    if (!safeEqual(token, SESSION_TOKEN)) {
      return NextResponse.json({ error: "Missing or invalid session token." }, { status: 401 });
    }
  }

  return null;
}

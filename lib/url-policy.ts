import { lookup } from "node:dns/promises";
import net from "node:net";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const lower = address.toLowerCase();
  return (
    lower === "::1" ||
    lower === "::" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80")
  );
}

/**
 * Outbound URL policy for the connectivity probe: no embedded credentials,
 * https for anything remote, and no private/link-local/metadata targets.
 * Returns an error string, or null when the URL is acceptable.
 */
export async function checkOutboundUrl(raw: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Invalid URL.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "Only http(s) URLs are supported.";
  }
  if (url.username || url.password) {
    return "URLs with embedded credentials are not allowed.";
  }
  const host = url.hostname;
  if (LOOPBACK.has(host)) return null;
  if (url.protocol !== "https:") {
    return "Remote endpoints must use https.";
  }

  try {
    const address = net.isIP(host) ? host : (await lookup(host)).address;
    if (isPrivateAddress(address)) {
      return "Private, link-local or metadata addresses are not allowed.";
    }
  } catch {
    // Unresolvable: let the request itself fail with a normal network error.
  }
  return null;
}

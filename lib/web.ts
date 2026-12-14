import { checkOutboundUrl } from "./url-policy";

const MAX_CHARS = 40_000;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

/** Turn an HTML page into readable text without pulling in a parser. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

/**
 * Fetch a URL under the outbound policy, following redirects manually so each
 * hop is re-checked (a redirect must not reach a private address).
 */
export async function fetchOutbound(
  rawUrl: string,
  maxChars = MAX_CHARS,
): Promise<{ ok: boolean; content: string }> {
  let url = rawUrl.trim();
  if (!url) return { ok: false, content: "ERROR: url is required." };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const policy = await checkOutboundUrl(url);
    if (policy) return { ok: false, content: `ERROR: ${policy}` };

    try {
      const response = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "user-agent": "SubQ-Synth/0.1 (local harness)",
          accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) return { ok: false, content: "ERROR: redirect without a location." };
        url = new URL(location, url).toString();
        continue;
      }

      if (!response.ok) {
        return {
          ok: false,
          content: `ERROR: HTTP ${response.status} ${response.statusText}`.trim(),
        };
      }

      const type = response.headers.get("content-type") ?? "";
      const raw = await response.text();
      const text =
        /html/i.test(type) || /<html/i.test(raw.slice(0, 500)) ? htmlToText(raw) : raw;
      return {
        ok: true,
        content:
          text.length > maxChars ? `${text.slice(0, maxChars)}\n… truncated` : text,
      };
    } catch (error) {
      return {
        ok: false,
        content: `ERROR: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  return { ok: false, content: "ERROR: too many redirects." };
}

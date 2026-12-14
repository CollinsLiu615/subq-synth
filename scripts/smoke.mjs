#!/usr/bin/env node
/**
 * HTTP-level smoke test against a running server (default: the 3250 app).
 * Usage: node scripts/smoke.mjs [http://127.0.0.1:3251]
 */
const base = (process.argv[2] ?? "http://127.0.0.1:3250").replace(/\/$/, "");

let failures = 0;

function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` · ${detail}` : ""}`);
  }
}

async function main() {
  console.log(`Smoke testing ${base}`);
  const page = await fetch(`${base}/`).catch(() => null);
  check("page responds", page !== null && page.status === 200, page ? String(page.status) : "unreachable");
  if (!page) process.exit(1);

  const csp = page.headers.get("content-security-policy") ?? "";
  check("CSP with a nonce", /nonce-/.test(csp));
  check("framing is denied", /frame-ancestors 'none'/.test(csp));
  const html = await page.text();
  check("inline scripts carry the nonce", html.includes("nonce="));

  const session = await fetch(`${base}/api/session`);
  const sessionJson = await session.json().catch(() => ({}));
  check("session endpoint is loopback-open", session.status === 200);
  check("session endpoint returns a token", typeof sessionJson.token === "string" && sessionJson.token.length > 20);

  const noToken = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ history: [], question: "hi" }),
  });
  check("chat without a token is 401", noToken.status === 401, String(noToken.status));

  const token = sessionJson.token ?? "";
  const plainText = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "text/plain", "x-synth-token": token },
    body: JSON.stringify({ history: [], question: "hi" }),
  });
  check("text/plain is 415", plainText.status === 415, String(plainText.status));

  const badHost = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-synth-token": token,
      "x-forwarded-host": "evil.example",
    },
    body: JSON.stringify({ history: [], question: "hi" }),
  });
  check("valid JSON body still reaches validation", badHost.status === 400 || badHost.status === 401, String(badHost.status));

  console.log(failures === 0 ? "\nAll smoke checks passed." : `\n${failures} smoke check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

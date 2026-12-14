import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fetchOutbound, htmlToText } from "../lib/web";

test("html is reduced to readable text", () => {
  const text = htmlToText(
    "<html><head><style>x{}</style></head><body><h1>Hi</h1><script>evil()</script><p>a &amp; b</p></body></html>",
  );
  assert.match(text, /Hi/);
  assert.match(text, /a & b/);
  assert.ok(!text.includes("<"));
  assert.ok(!text.includes("evil"));
});

test("fetch follows loopback URLs, re-checks redirects and strips HTML", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { location: "/page" });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<html><body><h1>Title</h1><p>Body text</p></body></html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  try {
    const page = await fetchOutbound(`http://127.0.0.1:${port}/page`);
    assert.equal(page.ok, true);
    assert.match(page.content, /Title/);
    assert.ok(!page.content.includes("<h1>"));

    const redirected = await fetchOutbound(`http://127.0.0.1:${port}/redirect`);
    assert.equal(redirected.ok, true);
    assert.match(redirected.content, /Body text/);

    const bad = await fetchOutbound("ftp://127.0.0.1/x");
    assert.equal(bad.ok, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

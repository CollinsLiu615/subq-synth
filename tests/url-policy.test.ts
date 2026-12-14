import { test } from "node:test";
import assert from "node:assert/strict";
import { checkOutboundUrl } from "../lib/url-policy";

test("loopback endpoints are allowed over http", async () => {
  assert.equal(await checkOutboundUrl("http://127.0.0.1:11434/v1/models"), null);
  assert.equal(await checkOutboundUrl("http://localhost:1234/v1/models"), null);
});

test("remote endpoints need https and no credentials", async () => {
  assert.ok(await checkOutboundUrl("http://api.example.com/v1"));
  assert.ok(await checkOutboundUrl("https://user:pass@example.com/v1"));
  assert.ok(await checkOutboundUrl("ftp://example.com"));
});

test("metadata, private and link-local addresses are rejected", async () => {
  assert.ok(await checkOutboundUrl("https://169.254.169.254/latest"));
  assert.ok(await checkOutboundUrl("https://10.0.0.5/v1"));
  assert.ok(await checkOutboundUrl("https://192.168.1.10/v1"));
  assert.ok(await checkOutboundUrl("https://172.20.0.1/v1"));
  assert.equal(await checkOutboundUrl("https://8.8.8.8/v1"), null);
});

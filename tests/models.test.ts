import { test } from "node:test";
import assert from "node:assert/strict";
import { MODEL_PRESETS, normalizeBaseUrl, validateModelForm } from "../lib/models";
import { parseModelTarget } from "../lib/api";
import { extractReasoning, mapUsage } from "../lib/subq";

test("base URLs are normalized for the OpenAI SDK", () => {
  assert.equal(normalizeBaseUrl("https://api.openai.com"), "https://api.openai.com/v1");
  assert.equal(normalizeBaseUrl("https://api.openai.com/v1/"), "https://api.openai.com/v1");
  assert.equal(normalizeBaseUrl("http://127.0.0.1:11434"), "http://127.0.0.1:11434/v1");
  assert.equal(normalizeBaseUrl("localhost:1234"), "http://localhost:1234/v1");
  assert.equal(normalizeBaseUrl("api.deepseek.com/v1"), "https://api.deepseek.com/v1");
  assert.equal(
    normalizeBaseUrl("https://x.dev/openai/v1/chat/completions"),
    "https://x.dev/openai/v1",
  );
  assert.equal(normalizeBaseUrl(""), "");
  assert.equal(normalizeBaseUrl("ftp://example.com"), "");
});

test("every preset has a usable endpoint and model", () => {
  for (const preset of MODEL_PRESETS) {
    assert.ok(normalizeBaseUrl(preset.baseUrl).startsWith("http"), preset.id);
    assert.ok(preset.model.length > 0, preset.id);
  }
});

test("model form validation normalizes the endpoint and defaults the name", () => {
  const form = {
    name: "",
    baseUrl: "http://127.0.0.1:1234",
    model: "qwen2.5-coder",
    apiKey: "",
    sendReasoningEffort: false,
    supportsTools: true,
    contextWindow: "64000",
    priceInput: "0.1",
    priceCached: "0.01",
    priceOutput: "0.5",
  };
  const result = validateModelForm(form);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.value.name, "qwen2.5-coder");
  assert.equal(result.value.baseUrl, "http://127.0.0.1:1234/v1");
  assert.equal(result.value.contextWindow, 64000);
  assert.equal(result.value.priceInput, 0.1);

  assert.equal(validateModelForm({ ...form, baseUrl: "ftp://example.com" }).ok, false);
  assert.equal(validateModelForm({ ...form, model: "   " }).ok, false);
});

test("the wire target defaults to SubQ and validates custom endpoints", () => {
  const subq = parseModelTarget({});
  assert.ok(subq.ok);
  if (subq.ok) {
    assert.equal(subq.target.provider, "subq");
    assert.equal(subq.target.sendReasoningEffort, true);
  }

  const custom = parseModelTarget({
    provider: "custom",
    baseUrl: "http://127.0.0.1:11434",
    model: "llama3.2",
    sendReasoningEffort: true,
  });
  assert.ok(custom.ok);
  if (custom.ok) {
    assert.equal(custom.target.baseUrl, "http://127.0.0.1:11434/v1");
    assert.equal(custom.target.model, "llama3.2");
    assert.equal(custom.target.sendReasoningEffort, true);
  }

  assert.equal(parseModelTarget({ provider: "custom", model: "m" }).ok, false);
  assert.equal(
    parseModelTarget({ provider: "custom", baseUrl: "http://x.dev", model: "" }).ok,
    false,
  );
});

test("usage mapping understands SubQ and DeepSeek cache fields", () => {
  assert.equal(
    mapUsage({ prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 4 } }).cachedTokens,
    4,
  );
  assert.equal(mapUsage({ prompt_tokens: 10, prompt_cache_hit_tokens: 6 }).cachedTokens, 6);
  assert.equal(mapUsage(null).cachedTokens, 0);
});

test("reasoning is read from SubQ and generic provider fields", () => {
  assert.equal(extractReasoning({ reasoning: "subq" }), "subq");
  assert.equal(extractReasoning({ reasoning_content: "deepseek" }), "deepseek");
  assert.equal(extractReasoning({}), null);
});

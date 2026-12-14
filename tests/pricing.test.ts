import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheSavings, costOf, formatUsd, hasPricing } from "../lib/pricing";
import {
  contextBudgetOf,
  contextWindowOf,
  DEFAULT_CONTEXT_WINDOW,
  SUBQ_CONTEXT_WINDOW,
} from "../lib/models";
import type { CustomModel, Usage } from "../lib/types";

const usage: Usage = {
  promptTokens: 1_000_000,
  completionTokens: 1_000_000,
  totalTokens: 2_000_000,
  cachedTokens: 500_000,
  reasoningTokens: 0,
};
const pricing = { input: 0.1, cached: 0.01, output: 0.5 };

test("cost uses uncached input, cached input and output rates", () => {
  // 500k uncached × 0.1 + 500k cached × 0.01 + 1M output × 0.5
  assert.ok(Math.abs(costOf(usage, pricing) - 0.555) < 1e-9);
  assert.equal(costOf(usage, { input: 0, cached: 0, output: 0 }), 0);
});

test("cache savings is the difference against the input price", () => {
  assert.ok(Math.abs(cacheSavings(usage, pricing) - 0.045) < 1e-9);
});

test("free pricing is detected", () => {
  assert.equal(hasPricing({ input: 0, cached: 0, output: 0 }), false);
  assert.equal(hasPricing(pricing), true);
});

test("USD formatting stays readable at every scale", () => {
  assert.equal(formatUsd(0), "$0");
  assert.equal(formatUsd(0.00001), "<$0.0001");
  assert.equal(formatUsd(0.0012), "$0.0012");
  assert.equal(formatUsd(0.42), "$0.420");
  assert.equal(formatUsd(12.5), "$12.50");
});

test("context window and budget follow the active model", () => {
  const custom = [
    {
      id: "c1",
      name: "Small",
      baseUrl: "http://127.0.0.1:1234/v1",
      model: "m",
      apiKey: "",
      sendReasoningEffort: false,
      supportsTools: true,
      contextWindow: 64000,
      createdAt: 1,
    },
  ] as CustomModel[];

  assert.equal(contextWindowOf(custom, "subq"), SUBQ_CONTEXT_WINDOW);
  assert.equal(contextWindowOf(custom, "c1"), 64000);
  assert.equal(contextWindowOf(custom, "missing"), DEFAULT_CONTEXT_WINDOW);
  assert.equal(contextBudgetOf(64000), 57600);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { callWithDowngrade, fieldToDrop } from "../lib/model-fallback";

function apiError(message: string, param?: string, status = 400) {
  return Object.assign(new Error(message), {
    status,
    error: { message, param },
  });
}

test("recognizes unsupported fields from provider errors", () => {
  assert.equal(
    fieldToDrop(apiError("Unsupported parameter: 'reasoning_effort'", "reasoning_effort")),
    "reasoning_effort",
  );
  assert.equal(fieldToDrop(apiError("tools are not supported")), "tools");
  assert.equal(fieldToDrop(apiError("invalid tool_choice")), "tool_choice");
  assert.equal(fieldToDrop(apiError("unknown json_schema")), "response_format");
  assert.equal(fieldToDrop(apiError("stream_options is not allowed")), "stream_options");
  assert.equal(fieldToDrop(apiError("bad prompt_cache_key")), "prompt_cache_key");
});

test("ignores non-400 errors and unrelated messages", () => {
  assert.equal(fieldToDrop(apiError("rate limited", undefined, 429)), null);
  assert.equal(fieldToDrop(apiError("the model is overloaded")), null);
  assert.equal(fieldToDrop(new Error("network down")), null);
});

test("drops the field once and remembers the downgrade", async () => {
  const payload: Record<string, unknown> = {
    model: "m",
    messages: [],
    reasoning_effort: "max",
  };
  const downgraded = new Set<string>();
  const seen: Record<string, unknown>[] = [];

  const result = await callWithDowngrade(
    payload,
    async (next) => {
      seen.push({ ...next });
      if ("reasoning_effort" in next) {
        throw apiError("Unsupported parameter: reasoning_effort", "reasoning_effort");
      }
      return "ok";
    },
    downgraded,
  );

  assert.equal(result, "ok");
  assert.equal(seen.length, 2);
  assert.equal("reasoning_effort" in payload, false);
  assert.deepEqual([...downgraded], ["reasoning_effort"]);
});

test("a second failure is not retried forever", async () => {
  const payload: Record<string, unknown> = { tools: [], reasoning_effort: "max" };
  const downgraded = new Set<string>();
  let calls = 0;
  await assert.rejects(
    callWithDowngrade(
      payload,
      async () => {
        calls += 1;
        throw apiError("Unsupported parameter: reasoning_effort", "reasoning_effort");
      },
      downgraded,
    ),
  );
  assert.equal(calls, 2);
});

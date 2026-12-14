import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateHistoryTokens, windowHistory } from "../lib/wire-window";
import type { HistoryTurn } from "../lib/types";

const user = (text: string): HistoryTurn => ({ role: "user", content: text });
const assistant = (text: string): HistoryTurn => ({ role: "assistant", content: text });

test("keeps the newest complete exchanges", () => {
  const history = [user("q1"), assistant("a1"), user("q2"), assistant("a2"), user("q3")];
  assert.equal(windowHistory(history, 1000).omittedSegments, 0);

  const tight = windowHistory(history, 12);
  assert.equal(tight.omittedSegments, 2);
  assert.deepEqual(
    tight.turns.map((turn) => turn.content),
    ["q3"],
  );
});

test("never splits a tool exchange from its question", () => {
  const history: HistoryTurn[] = [
    user("q1"),
    assistant("a1"),
    user("q2"),
    {
      role: "assistant",
      content: null,
      tool_calls: [
        { id: "c1", type: "function", function: { name: "read_file", arguments: "{}" } },
      ],
    },
    { role: "tool", tool_call_id: "c1", content: "t".repeat(400) },
    assistant("a2"),
  ];
  const { turns, omittedSegments } = windowHistory(history, 150);
  assert.equal(omittedSegments, 1);
  assert.deepEqual(
    turns.map((turn) => turn.role),
    ["user", "assistant", "tool", "assistant"],
  );
});

test("always keeps the last exchange even if it is over budget", () => {
  const history = [user("q1"), user("q2"), assistant("x".repeat(10_000))];
  const { turns, omittedSegments } = windowHistory(history, 10);
  assert.equal(omittedSegments, 1);
  assert.equal(turns[0].content, "q2");
});

test("the token estimate grows with content", () => {
  assert.ok(
    estimateHistoryTokens([user("x".repeat(400))]) >
      estimateHistoryTokens([user("x")]),
  );
});

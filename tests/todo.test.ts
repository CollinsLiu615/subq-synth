import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTodos, parseTodos } from "../lib/todo";

test("valid todo lists are normalized", () => {
  const parsed = parseTodos({
    todos: [
      { text: "  inspect the repo ", status: "done" },
      { text: "write the fix", status: "in_progress" },
      { text: "run tests", status: "nonsense" },
    ],
  });
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.todos, [
    { text: "inspect the repo", status: "done" },
    { text: "write the fix", status: "in_progress" },
    { text: "run tests", status: "pending" },
  ]);
  assert.equal(
    formatTodos(parsed.todos),
    "[x] inspect the repo\n[~] write the fix\n[ ] run tests",
  );
});

test("invalid todo lists are rejected", () => {
  assert.equal(parseTodos({ todos: [] }).ok, false);
  assert.equal(parseTodos({}).ok, false);
  assert.equal(parseTodos({ todos: [{ status: "done" }] }).ok, false);
  assert.equal(
    parseTodos({ todos: Array.from({ length: 51 }, () => ({ text: "x", status: "done" })) }).ok,
    false,
  );
});

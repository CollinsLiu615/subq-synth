import { test } from "node:test";
import assert from "node:assert/strict";
import { diffStats, unifiedDiff } from "../lib/diff";

test("identical text has no diff", () => {
  assert.equal(unifiedDiff("a\nb\n", "a\nb\n"), "");
});

test("a changed line is shown as a removal and an addition", () => {
  const diff = unifiedDiff("a\nb\nc\n", "a\nB\nc\n");
  assert.match(diff, /^@@/m);
  assert.match(diff, /^- b$/m);
  assert.match(diff, /^\+ B$/m);
  assert.match(diff, /^  a$/m);
});

test("added lines are counted and rendered", () => {
  const diff = unifiedDiff("a\n", "a\nb\nc\n");
  assert.match(diff, /^\+ b$/m);
  assert.match(diff, /^\+ c$/m);
  assert.deepEqual(diffStats("a\n", "a\nb\nc\n"), { added: 2, removed: 0 });
});

test("large diffs are truncated", () => {
  const diff = unifiedDiff("", "x\n".repeat(10_000));
  assert.ok(diff.length < 4_200);
  assert.match(diff, /truncated/);
});

test("diff stats count both sides", () => {
  assert.deepEqual(diffStats("a\nb\nc", "a\nc"), { added: 0, removed: 1 });
  assert.deepEqual(diffStats("", "a\nb"), { added: 2, removed: 0 });
});

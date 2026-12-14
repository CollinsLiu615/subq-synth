import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprint } from "../lib/context";
import {
  advanceBaseline,
  diffContext,
  formatContextUpdate,
  hashesOf,
  pendingContextChanges,
} from "../lib/context-update";
import type { IngestedFile } from "../lib/types";

function file(path: string, content: string): IngestedFile {
  return {
    path,
    content,
    bytes: new TextEncoder().encode(content).length,
    hash: fingerprint(content),
  };
}

test("diff detects added, modified and dropped files", () => {
  const baseline = {
    "a.ts": fingerprint("old"),
    "b.ts": fingerprint("same"),
    "gone.ts": "deadbeef-1",
  };
  const files = [file("a.ts", "new"), file("b.ts", "same"), file("c.ts", "fresh")];
  assert.deepEqual(
    diffContext(baseline, files).map((change) => `${change.kind}:${change.path}`),
    ["modified:a.ts", "added:c.ts", "dropped:gone.ts"],
  );
});

test("pending changes only consider the selected files", () => {
  const baseline = hashesOf([file("a.ts", "x")]);
  const files = [file("a.ts", "x"), file("b.ts", "y")];
  assert.equal(pendingContextChanges(baseline, ["a.ts"], files).length, 0);
  assert.equal(pendingContextChanges(baseline, ["a.ts", "b.ts"], files).length, 1);
});

test("the addendum carries new content and never repeats unchanged files", () => {
  const files = [file("a.ts", "const a = 2;"), file("b.ts", "unchanged body")];
  const baseline = {
    "a.ts": fingerprint("const a = 1;"),
    "b.ts": fingerprint("unchanged body"),
    "gone.ts": "deadbeef-1",
  };
  const update = formatContextUpdate(diffContext(baseline, files), files);
  assert.match(update.text, /^\[WORKSPACE UPDATE\]/);
  assert.match(update.text, /modified: a\.ts/);
  assert.match(update.text, /const a = 2;/);
  assert.match(update.text, /dropped: gone\.ts/);
  assert.ok(!update.text.includes("unchanged body"));
  assert.equal(update.delivered.length, 2);
  assert.deepEqual(update.omitted, []);
  assert.equal(
    update.text,
    formatContextUpdate(diffContext(baseline, files), files).text,
  );
});

test("the addendum respects a size budget", () => {
  const files = [file("a.ts", "x".repeat(5000)), file("b.ts", "y".repeat(5000))];
  const baseline = { "a.ts": "old-1", "b.ts": "old-2" };
  const update = formatContextUpdate(diffContext(baseline, files), files, {
    maxChars: 100,
  });
  assert.match(update.text, /change\(s\) omitted/);
  assert.ok(update.omitted.length > 0);
  assert.ok(update.delivered.length < 2);
});

test("the baseline only advances for delivered changes", () => {
  const files = [file("a.ts", "A2"), file("b.ts", "B2")];
  const current = hashesOf(files);
  const baseline = { "a.ts": "old-a", "b.ts": "old-b" };
  const next = advanceBaseline(
    baseline,
    [{ path: "a.ts", kind: "modified" }],
    current,
  );
  assert.equal(next["a.ts"], current["a.ts"]);
  assert.equal(next["b.ts"], "old-b");
  // b.ts is still reported as pending.
  assert.deepEqual(
    diffContext(next, files).map((change) => change.path),
    ["b.ts"],
  );
});

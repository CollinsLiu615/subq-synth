import { test } from "node:test";
import assert from "node:assert/strict";
import { applyHunks, buildHunks } from "../lib/hunks";

const beforeLines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
const afterLines = [...beforeLines];
afterLines[1] = "CHANGED 2";
afterLines[24] = "CHANGED 25";
const BEFORE = `${beforeLines.join("\n")}\n`;
const AFTER = `${afterLines.join("\n")}\n`;

test("a wide change splits into separate hunks", () => {
  const hunks = buildHunks(BEFORE, AFTER);
  assert.equal(hunks.length, 2);
  assert.match(hunks[0].header, /^@@/);
});

test("applying every hunk reproduces the new text", () => {
  const hunks = buildHunks(BEFORE, AFTER);
  assert.equal(
    applyHunks(
      BEFORE,
      hunks,
      hunks.map((hunk) => hunk.index),
    ),
    AFTER,
  );
});

test("applying one hunk leaves the others untouched", () => {
  const hunks = buildHunks(BEFORE, AFTER);
  const partial = applyHunks(BEFORE, hunks, [0]);
  assert.match(partial, /^line 1\nCHANGED 2\n/);
  assert.match(partial, /\nline 24\nline 25\n/);
});

test("no hunks selected returns the original", () => {
  assert.equal(applyHunks(BEFORE, buildHunks(BEFORE, AFTER), []), BEFORE);
});

test("insertions and deletions round-trip", () => {
  const inserted = "a\nb\nX\ny\nc\n";
  const insertHunks = buildHunks("a\nb\nc\n", inserted);
  assert.equal(
    applyHunks(
      "a\nb\nc\n",
      insertHunks,
      insertHunks.map((h) => h.index),
    ),
    inserted,
  );

  const deleted = "a\nc\n";
  const deleteHunks = buildHunks("a\nb\nc\n", deleted);
  assert.equal(
    applyHunks(
      "a\nb\nc\n",
      deleteHunks,
      deleteHunks.map((h) => h.index),
    ),
    deleted,
  );
});

test("identical text has no hunks", () => {
  assert.deepEqual(buildHunks("same", "same"), []);
});

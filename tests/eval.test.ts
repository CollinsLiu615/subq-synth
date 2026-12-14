import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  loadEvalDataset,
  parseEvalLine,
  scoreAnswer,
  summarize,
} from "../lib/eval";

const VALID = JSON.stringify({
  id: "case-1",
  files: [{ path: "src/a.ts", content: "export const a = 1;\n" }],
  question: "What does a equal?",
  answerContains: ["1"],
});

test("a valid JSONL line becomes a case", () => {
  const parsed = parseEvalLine(VALID, 0);
  assert.ok(parsed);
  assert.equal(parsed?.id, "case-1");
  assert.equal(parsed?.mode, "ask");
  assert.equal(parsed?.files[0].path, "src/a.ts");
});

test("malformed lines are rejected", () => {
  assert.equal(parseEvalLine("not json", 0), null);
  assert.deepEqual(
    parseEvalLine(JSON.stringify({ question: "x" }), 1)?.files,
    [],
  );
  assert.equal(
    parseEvalLine(JSON.stringify({ files: "nope", question: "x" }), 2),
    null,
  );
  // An empty file list is allowed: the CLI can supply a whole repo instead.
  assert.equal(
    parseEvalLine(JSON.stringify({ files: [], question: "x" }), 2)?.question,
    "x",
  );
});

test("datasets load from JSONL and count invalid lines", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-eval-"));
  try {
    const file = path.join(dir, "data.jsonl");
    await writeFile(file, `${VALID}\n\n{bad}\n`);
    const { cases, invalid } = await loadEvalDataset(file);
    assert.equal(cases.length, 1);
    assert.equal(invalid, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("scoring uses substring expectations and returns null without one", () => {
  assert.equal(scoreAnswer({ answerContains: ["1"] }, "a equals 1"), true);
  assert.equal(scoreAnswer({ answerContains: ["2"] }, "a equals 1"), false);
  assert.equal(scoreAnswer({ answer: "forty two" }, "The answer is forty two."), true);
  assert.equal(scoreAnswer({}, "anything"), null);
});

test("summary counts only scored cases", () => {
  const summary = summarize([
    { id: "a", question: "", answer: "", pass: true, promptTokens: 0, cachedTokens: 0, completionTokens: 0 },
    { id: "b", question: "", answer: "", pass: false, promptTokens: 0, cachedTokens: 0, completionTokens: 0 },
    { id: "c", question: "", answer: "", pass: null, promptTokens: 0, cachedTokens: 0, completionTokens: 0 },
  ]);
  assert.deepEqual(summary, { total: 3, scored: 2, passed: 1, accuracy: 0.5 });
});

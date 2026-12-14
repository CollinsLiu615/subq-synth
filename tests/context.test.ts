import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildContextWithRules,
  buildRepoMap,
  detectRulesFiles,
  estimateTokens,
  fingerprint,
} from "../lib/context";
import type { IngestedFile } from "../lib/types";

function file(path: string, content: string): IngestedFile {
  return { path, content, bytes: new TextEncoder().encode(content).length };
}

const SAMPLE = [
  file("src/b.ts", "export const b = 1;\n"),
  file("AGENTS.md", "Never use any.\n"),
  file("src/a.ts", "export const a = 1;\n"),
];

test("serialization is deterministic regardless of upload order", () => {
  const one = buildContextWithRules(SAMPLE);
  const two = buildContextWithRules([SAMPLE[2], SAMPLE[0], SAMPLE[1]]);
  assert.equal(one, two);
});

test("rules files move into a trailing project-rules block exactly once", () => {
  const context = buildContextWithRules(SAMPLE);
  const rulesBlock = context.slice(context.indexOf("<project-rules>"));
  // Once in the rules block (the repo map may also name the file).
  assert.equal(rulesBlock.match(/AGENTS\.md/g)?.length, 1);
  assert.ok(context.indexOf("<project-rules>") > context.indexOf("src/b.ts"));
  assert.ok(context.indexOf("<project-rules>") < context.indexOf("Never use any."));
  assert.deepEqual(detectRulesFiles(SAMPLE), ["AGENTS.md"]);
});

test("no project-rules block when the repo has no rules file", () => {
  const context = buildContextWithRules([file("a.ts", "const a = 1;\n")]);
  assert.ok(!context.includes("<project-rules>"));
  assert.ok(context.startsWith('<subq-synth-context version="1"'));
});

test("multiple rules files serialize in a stable order", () => {
  const agents = file("AGENTS.md", "agents");
  const claude = file("CLAUDE.md", "claude");
  assert.equal(
    buildContextWithRules([agents, claude]),
    buildContextWithRules([claude, agents]),
  );
});

test("the envelope nonce is derived from the body", () => {
  const context = buildContextWithRules(SAMPLE);
  const match = context.match(/^<subq-synth-context version="1" id="([0-9a-f]+)"/);
  assert.ok(match);
  assert.ok(context.endsWith(`</subq-synth-context id="${match[1]}">`));
});

test("content is preserved verbatim", () => {
  const tricky = "<file>not a tag</file>\n  indented\n\ttabbed\n";
  const context = buildContextWithRules([file("weird.md", tricky)]);
  assert.ok(context.includes(tricky));
});

test("token estimate grows with text and counts CJK per character", () => {
  assert.ok(estimateTokens("const a = 1;\n") > 0);
  assert.ok(estimateTokens("中文".repeat(100)) >= 200);
  assert.ok(estimateTokens("a".repeat(4000)) < estimateTokens("a".repeat(8000)));
});

test("fingerprint is stable and length-sensitive", () => {
  assert.equal(fingerprint("abc"), fingerprint("abc"));
  assert.notEqual(fingerprint("abc"), fingerprint("abd"));
  assert.notEqual(fingerprint("abc"), fingerprint("abc "));
});

test("the repo map lists files with exported symbols, deterministically", () => {
  const map = buildRepoMap(SAMPLE);
  assert.match(map, /^<repo-map files="3"/);
  assert.match(map, /src\/a\.ts/);
  assert.match(map, /AGENTS\.md/);
  assert.match(map, /: a$/m);
  assert.ok(map.indexOf("src/a.ts") < map.indexOf("src/b.ts"));
  assert.equal(map, buildRepoMap([...SAMPLE].reverse()));
});

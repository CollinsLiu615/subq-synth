import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildManifest,
  clampSelection,
  manifestTokens,
  summarizeManifest,
  type ManifestEntry,
} from "../lib/auto-context";
import { buildPlanMessages, parsePlan } from "../lib/plan";
import { findDuplicateGroups } from "../lib/files";
import type { IngestedFile } from "../lib/types";

const ENTRIES: ManifestEntry[] = [
  { path: "src/a.ts", tokens: 100, bytes: 400, group: "src" },
  { path: "src/b.ts", tokens: 200, bytes: 800, group: "src" },
  { path: "docs/c.md", tokens: 50, bytes: 200, group: "docs" },
];

function file(path: string, content: string): IngestedFile {
  return { path, content, bytes: new TextEncoder().encode(content).length };
}

test("manifest is path-sorted and groups are ranked by tokens", () => {
  const manifest = buildManifest([
    file("src/b.ts", "const b = 2;\n"),
    file("README.md", "# hi\n"),
    file("src/a.ts", "const a = 1;\n"),
  ]);
  assert.deepEqual(
    manifest.map((entry) => entry.path),
    ["README.md", "src/a.ts", "src/b.ts"],
  );
  const groups = summarizeManifest(manifest);
  assert.equal(groups[0].name, "src");
  assert.equal(groups[0].files, 2);
  assert.equal(manifestTokens(manifest), groups.reduce((n, g) => n + g.tokens, 0));
});

test("selection respects the planner order and the budget", () => {
  const result = clampSelection(ENTRIES, ["src/b.ts", "missing.ts", "src/a.ts"], 250, false);
  assert.deepEqual(result.selected, ["src/b.ts"]);
  assert.deepEqual(result.dropped, ["src/a.ts"]);
  assert.equal(result.tokens, 200);
});

test("selection fills remaining headroom deterministically", () => {
  const result = clampSelection(ENTRIES, ["src/b.ts"], 1000);
  assert.deepEqual(result.selected, ["src/b.ts", "docs/c.md", "src/a.ts"]);
  assert.equal(result.tokens, 350);
});

test("duplicate detection is exact and lossless", () => {
  const groups = findDuplicateGroups([
    file("a.ts", "same"),
    file("nested/a.ts", "same"),
    file("b.ts", "different"),
    file("c.ts", "same"),
  ]);
  assert.deepEqual(groups, [{ keep: "a.ts", duplicates: ["nested/a.ts", "c.ts"] }]);
  assert.deepEqual(findDuplicateGroups([file("a.ts", "x"), file("b.ts", "y")]), []);
});

test("planner JSON is parsed from clean, fenced and chatty replies", () => {
  const plan = { keep: ["src/a.ts"], groups: [{ name: "src", decision: "keep", reason: "core" }], summary: "s" };
  for (const text of [
    JSON.stringify(plan),
    "```json\n" + JSON.stringify(plan) + "\n```",
    `Here is the plan:\n${JSON.stringify(plan)}\nDone.`,
  ]) {
    const parsed = parsePlan(text);
    assert.ok(parsed, text.slice(0, 20));
    assert.deepEqual(parsed?.keep, ["src/a.ts"]);
    assert.equal(parsed?.groups[0].name, "src");
  }
  assert.equal(parsePlan("not json at all"), null);
  assert.equal(parsePlan("{}"), null);
});

test("the planner prompt carries the manifest and the locale-specific instructions", () => {
  const en = buildPlanMessages({ entries: ENTRIES, budget: 1234, rules: ["AGENTS.md"], locale: "en" });
  const zh = buildPlanMessages({ entries: ENTRIES, budget: 1234, rules: ["AGENTS.md"], locale: "zh" });
  assert.ok(en[1].content.includes("src/b.ts\t200"));
  assert.ok(en[1].content.includes("1234"));
  assert.match(zh[1].content, /简体中文/);
  assert.equal(en[0].content, zh[0].content);
});

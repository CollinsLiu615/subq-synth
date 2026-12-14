import { test } from "node:test";
import assert from "node:assert/strict";
import { applyGitignore, isIgnoredByGitignore, parseGitignore } from "../lib/gitignore";
import type { IngestedFile } from "../lib/types";

function file(path: string, content: string): IngestedFile {
  return { path, content, bytes: content.length };
}

test("root .gitignore patterns apply with git semantics", () => {
  const rules = parseGitignore([file(".gitignore", "dist/\n*.log\n!keep.log\n/secret.txt\n")]);
  assert.equal(isIgnoredByGitignore(rules, "dist/bundle.js"), true);
  assert.equal(isIgnoredByGitignore(rules, "logs/app.log"), true);
  assert.equal(isIgnoredByGitignore(rules, "logs/keep.log"), false);
  assert.equal(isIgnoredByGitignore(rules, "secret.txt"), true);
  assert.equal(isIgnoredByGitignore(rules, "nested/secret.txt"), false);
  assert.equal(isIgnoredByGitignore(rules, "src/app.ts"), false);
});

test("nested .gitignore applies relative to its folder", () => {
  const rules = parseGitignore([file("packages/a/.gitignore", "generated/\n")]);
  assert.equal(isIgnoredByGitignore(rules, "packages/a/generated/x.ts"), true);
  assert.equal(isIgnoredByGitignore(rules, "packages/b/generated/x.ts"), false);
});

test("directory patterns match at any depth", () => {
  const rules = parseGitignore([file(".gitignore", "dist/\n")]);
  assert.equal(isIgnoredByGitignore(rules, "src/dist/x.ts"), true);
});

test("applyGitignore reports how many files were dropped", () => {
  const all = [file(".gitignore", "*.min.js\n"), file("a.min.js", "x"), file("a.ts", "y")];
  const { kept, ignored } = applyGitignore(all, all);
  assert.deepEqual(kept.map((f) => f.path), [".gitignore", "a.ts"]);
  assert.equal(ignored, 1);
});

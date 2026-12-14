import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildFileTree,
  collectFiles,
  flattenTree,
  selectionState,
} from "../lib/file-tree";
import type { IngestedFile } from "../lib/types";

function file(path: string, bytes = 10): IngestedFile {
  return { path, content: "x".repeat(bytes), bytes };
}

const tree = buildFileTree([
  file("src/app/page.tsx"),
  file("src/app/layout.tsx"),
  file("src/lib/store.ts", 20),
  file("README.md"),
]);

test("tree groups by directory and counts descendants", () => {
  assert.equal(tree.files, 4);
  assert.equal(tree.bytes, 50);
  const src = tree.children.find((child) => child.name === "src");
  assert.ok(src);
  assert.equal(src?.files, 3);
  assert.deepEqual(
    src?.children.map((child) => child.name),
    ["app", "lib"],
  );
});

test("flatten shows only expanded directories", () => {
  assert.deepEqual(
    flattenTree(tree, new Set()).map((row) => row.path),
    ["src", "README.md"],
  );
  assert.deepEqual(
    flattenTree(tree, new Set(["src", "src/app"])).map((row) => row.path),
    ["src", "src/app", "src/app/layout.tsx", "src/app/page.tsx", "src/lib", "README.md"],
  );
});

test("collectFiles and selection state work per directory", () => {
  const src = tree.children.find((child) => child.name === "src")!;
  const files = collectFiles(src);
  assert.equal(files.length, 3);
  assert.equal(selectionState(src, new Set()), "none");
  assert.equal(selectionState(src, new Set(["src/lib/store.ts"])), "some");
  assert.equal(selectionState(src, new Set(files)), "all");
});

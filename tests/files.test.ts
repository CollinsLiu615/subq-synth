import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendFiles,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  shouldIncludeFile,
} from "../lib/files";
import type { IngestedFile } from "../lib/types";

function file(path: string, bytes: number): IngestedFile {
  return { path, content: "x".repeat(bytes), bytes };
}

test("whitelist accepts source files and rejects binaries", () => {
  assert.equal(shouldIncludeFile("src/app/page.tsx", 1200).ok, true);
  assert.equal(shouldIncludeFile("README.md", 1200).ok, true);
  assert.equal(shouldIncludeFile("assets/logo.png", 1200).ok, false);
  assert.equal(shouldIncludeFile("docs/paper.pdf", 1200).ok, false);
});

test("ignored directories and lockfiles are skipped", () => {
  assert.equal(shouldIncludeFile("node_modules/react/index.js", 10).ok, false);
  assert.equal(shouldIncludeFile("repo/.next/server/chunk.js", 10).ok, false);
  assert.equal(shouldIncludeFile("package-lock.json", 10).ok, false);
});

test("root build output is ignored but same-named source folders are not", () => {
  assert.equal(shouldIncludeFile("build/app.js", 10).ok, false);
  assert.equal(shouldIncludeFile("src/build/app.ts", 10).ok, true);
  assert.equal(shouldIncludeFile("src/env/config.ts", 10).ok, true);
});

test("common config and dot files are accepted", () => {
  for (const path of [
    ".gitignore",
    ".editorconfig",
    "go.mod",
    "Podfile",
    "Jenkinsfile",
    "Dockerfile.dev",
  ]) {
    assert.equal(shouldIncludeFile(path, 10).ok, true, path);
  }
});

test("secret-bearing paths never enter the context", () => {
  for (const path of [
    ".env",
    "app/.env.local",
    "keys/id_rsa",
    "cert.pem",
    "secrets.yaml",
    ".ssh/id_ed25519",
    ".aws/credentials",
    ".npmrc",
    ".git-credentials",
  ]) {
    assert.equal(shouldIncludeFile(path, 10).ok, false, path);
  }
  // A normal module that happens to be called credentials.ts is not a secret.
  assert.equal(shouldIncludeFile("src/credentials.ts", 10).ok, true);
});

test("per-file cap is enforced", () => {
  assert.equal(shouldIncludeFile("big.ts", MAX_FILE_BYTES).ok, true);
  assert.equal(shouldIncludeFile("big.ts", MAX_FILE_BYTES + 1).ok, false);
});

test("append keeps previous files and enforces the cumulative cap", () => {
  const capacity = Math.floor(MAX_TOTAL_BYTES / MAX_FILE_BYTES);
  const many = Array.from({ length: capacity }, (_, i) => file(`f${i}.ts`, MAX_FILE_BYTES));
  const first = appendFiles([], many);
  assert.equal(first.files.length, capacity);
  assert.equal(first.totalBytes, capacity * MAX_FILE_BYTES);
  assert.equal(first.overflow, false);

  const second = appendFiles(first.files, [file("extra.ts", MAX_FILE_BYTES)]);
  assert.equal(second.files.length, capacity);
  assert.equal(second.overflow, true);
  assert.equal(second.totalBytes, capacity * MAX_FILE_BYTES);

  const small = appendFiles([], [file("a.ts", 600)], 1000);
  assert.equal(appendFiles(small.files, [file("b.ts", 500)], 1000).overflow, true);
});

test("re-uploading the same path replaces instead of duplicating", () => {
  const result = appendFiles([file("a.ts", 10)], [file("a.ts", 42)]);
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].bytes, 42);
  assert.equal(result.totalBytes, 42);
});

test("rejected files carry a reason", () => {
  const result = appendFiles([], [file("logo.png", 10), file("a.ts", 10)]);
  assert.equal(result.files.length, 1);
  assert.equal(result.rejected.length, 1);
  assert.match(result.rejected[0].reason, /binary|whitelist/);
});

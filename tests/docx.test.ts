import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { docxToText, isDocxPath } from "../lib/docx";
import { shouldIncludeFile } from "../lib/files";

test("docx is an accepted ingest format", () => {
  assert.equal(shouldIncludeFile("docs/brief.docx", 1000).ok, true);
  assert.equal(isDocxPath("a/b.DOCX"), true);
  assert.equal(isDocxPath("a/b.md"), false);
});

test("extracts text from a real docx", async () => {
  const buffer = await readFile("tests/fixtures/sample.docx");
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
  const text = await docxToText(arrayBuffer);
  assert.match(text, /Hello from a docx fixture/);
  assert.match(text, /SubQ/);
});

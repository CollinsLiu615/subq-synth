import { test } from "node:test";
import assert from "node:assert/strict";
import { detectLanguage, extractSuggestedQuestions } from "../lib/report";

const EN = `## Architecture
stuff

## Suggested questions
- Where is authentication enforced?
- What happens if \`cache\` is full?
- Which tests cover the parser?

## Next
more`;

const ZH = `## 架构
内容

## 建议追问的问题
1. 鉴权在哪里做的？
2. 缓存满了会怎样？
3. 哪些测试覆盖了解析器？

## 其他`;

test("reads the English suggested-questions section", () => {
  assert.deepEqual(extractSuggestedQuestions(EN), [
    "Where is authentication enforced?",
    "What happens if cache is full?",
    "Which tests cover the parser?",
  ]);
});

test("reads the Chinese section and numbered items", () => {
  assert.deepEqual(extractSuggestedQuestions(ZH), [
    "鉴权在哪里做的？",
    "缓存满了会怎样？",
    "哪些测试覆盖了解析器？",
  ]);
});

test("returns nothing without a section", () => {
  assert.deepEqual(extractSuggestedQuestions("## Only a summary\n- not a question list"), []);
  assert.deepEqual(extractSuggestedQuestions(""), []);
});

test("caps the number and length of questions", () => {
  const report = `## Suggested questions\n${Array.from(
    { length: 10 },
    (_, i) => `- question number ${i} ${"x".repeat(400)}`,
  ).join("\n")}`;
  const questions = extractSuggestedQuestions(report);
  assert.equal(questions.length, 6);
  assert.ok(questions.every((question) => question.length <= 301));
});

test("detects the language of a report", () => {
  assert.equal(detectLanguage(""), "unknown");
  assert.equal(detectLanguage("## Architecture\nThe cache lives in lib/context.ts."), "en");
  assert.equal(detectLanguage("## 架构\n缓存逻辑在 lib/context.ts 里，负责前缀稳定。"), "zh");
  assert.equal(detectLanguage(EN), "en");
  assert.equal(detectLanguage(ZH), "zh");
});

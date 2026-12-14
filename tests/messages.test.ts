import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildChatMessages,
  buildSynthMessages,
  prefixOf,
  toHistory,
} from "../lib/messages";
import { ASK_PREFIX, AUDIT_PREFIX, STABLE_SYSTEM } from "../lib/prompts";

const CONTEXT = "<subq-synth-context>…repo bytes…</subq-synth-context>";

test("synth and chat share a byte-identical prefix", () => {
  const synth = buildSynthMessages(CONTEXT);
  const chat = buildChatMessages(CONTEXT, [], "What is this?", "ask");
  assert.equal(prefixOf(synth), prefixOf(chat));
  assert.equal(chat[0].content, STABLE_SYSTEM);
  assert.equal(chat[1].content, CONTEXT);
});

test("chat starts with the priming assistant turn and appends history", () => {
  const history = [
    { role: "user" as const, content: "first question" },
    { role: "assistant" as const, content: "first answer" },
  ];
  const messages = buildChatMessages(CONTEXT, history, "second question", "audit");
  assert.equal(messages[2].role, "assistant");
  assert.match(messages[2].content ?? "", /read the provided context/i);
  assert.deepEqual(messages.slice(3, 5), history);
  assert.equal(messages.at(-1)?.content, `${AUDIT_PREFIX}second question`);
});

test("mode only changes the final user turn", () => {
  const ask = buildChatMessages(CONTEXT, [], "q", "ask");
  const audit = buildChatMessages(CONTEXT, [], "q", "audit");
  assert.equal(prefixOf(ask), prefixOf(audit));
  assert.equal(ask.at(-1)?.content, `${ASK_PREFIX}q`);
  assert.equal(audit.at(-1)?.content, `${AUDIT_PREFIX}q`);
  assert.notEqual(ask.at(-1)?.content, audit.at(-1)?.content);
});

test("empty history turns are dropped", () => {
  const messages = buildChatMessages(
    CONTEXT,
    [{ role: "assistant", content: "   " }],
    "q",
    "ask",
  );
  assert.equal(messages.length, 4);
});

test("history replays the exact wire text of past turns", () => {
  const history = toHistory([
    { role: "user", content: "why?", wire: `${AUDIT_PREFIX}why?` },
    { role: "assistant", content: "because" },
  ]);
  assert.deepEqual(history, [
    { role: "user", content: `${AUDIT_PREFIX}why?` },
    { role: "assistant", content: "because" },
  ]);
});

test("chat without a repository context starts from the system message", () => {
  const messages = buildChatMessages("", [], "hello", "ask");
  assert.deepEqual(
    messages.map((message) => message.role),
    ["system", "user"],
  );
});

test("locale changes only the variable turn, never the prefix", () => {
  const en = buildChatMessages(CONTEXT, [], "q", "ask", "en");
  const zh = buildChatMessages(CONTEXT, [], "q", "ask", "zh");
  assert.equal(prefixOf(en), prefixOf(zh));
  assert.equal(en.at(-1)?.content, `${ASK_PREFIX}q`);
  assert.match(zh.at(-1)?.content ?? "", /请用简体中文回答/);

  const synthEn = buildSynthMessages(CONTEXT, "en");
  const synthZh = buildSynthMessages(CONTEXT, "zh");
  assert.equal(synthEn[0].content, synthZh[0].content);
  assert.equal(synthEn[1].content, synthZh[1].content);
  assert.notEqual(synthEn[2].content, synthZh[2].content);
});

test("failed and cancelled turns are never replayed", () => {
  const history = toHistory([
    { role: "user", content: "q" },
    { role: "assistant", content: "partial", kind: "error" },
    { role: "user", content: "retry" },
    { role: "assistant", content: "cancelled", kind: "cancelled" },
  ]);
  assert.deepEqual(history, [
    { role: "user", content: "q" },
    { role: "user", content: "retry" },
  ]);
});

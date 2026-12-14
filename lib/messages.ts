import {
  PRIMING_ASSISTANT,
  STABLE_SYSTEM,
  localeDirective,
  modePrefix,
  synthesisInstruction,
} from "./prompts";
import type { ChatMessage, HistoryTurn, Locale, Mode } from "./types";

export type WireMessage = HistoryTurn;

/** Synthesis request: [system, context, instruction]. */
export function buildSynthMessages(
  contextWithRules: string,
  locale: Locale = "en",
): WireMessage[] {
  return [
    { role: "system", content: STABLE_SYSTEM },
    { role: "user", content: contextWithRules },
    { role: "user", content: synthesisInstruction(locale) },
  ];
}

/**
 * Chat request: [system, context?, priming assistant?, ...history, question].
 *
 * History is the exact wire sequence of past turns (including assistant
 * tool_calls and tool results), so this request is a strict extension of the
 * previous one whenever the same context prefix is used.
 */
export function buildChatMessages(
  contextWithRules: string,
  history: HistoryTurn[],
  question: string,
  mode: Mode,
  locale: Locale = "en",
): WireMessage[] {
  const turns = history.filter((turn) => {
    if (turn.role === "system") return false;
    if (turn.role === "tool") {
      return typeof turn.tool_call_id === "string" && typeof turn.content === "string";
    }
    if (turn.role === "assistant" && Array.isArray(turn.tool_calls) && turn.tool_calls.length > 0) {
      return true;
    }
    return Boolean(turn.content && turn.content.trim());
  });

  const prefix: WireMessage[] = [{ role: "system", content: STABLE_SYSTEM }];
  if (contextWithRules) {
    prefix.push(
      { role: "user", content: contextWithRules },
      { role: "assistant", content: PRIMING_ASSISTANT },
    );
  }

  return [
    ...prefix,
    ...turns,
    { role: "user", content: `${modePrefix(mode)}${localeDirective(locale)}${question}` },
  ];
}

/** The part of the request that must never change within a session. */
export function prefixOf(messages: WireMessage[]): string {
  return `${messages[0]?.content ?? ""}\u0000${messages[1]?.content ?? ""}`;
}

/**
 * Replay history exactly as it went over the wire: user turns keep their mode
 * prefix, assistant turns keep the tool exchange that produced them.
 */
export function toHistory(
  messages: Pick<ChatMessage, "role" | "content" | "wire" | "wireTurns" | "kind">[],
): HistoryTurn[] {
  const history: HistoryTurn[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      if (!message.content.trim()) continue;
      history.push({ role: "user", content: message.wire ?? message.content });
      continue;
    }
    for (const turn of message.wireTurns ?? []) history.push(turn);
    if (message.kind === "error" || message.kind === "cancelled") continue;
    if (message.content.trim()) {
      history.push({ role: "assistant", content: message.content });
    }
  }
  return history;
}

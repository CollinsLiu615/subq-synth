import type { HistoryTurn } from "./types";

/** Rough token estimate for one wire turn (content + structural overhead). */
export function estimateTurnTokens(turn: HistoryTurn): number {
  let chars = turn.content?.length ?? 0;
  for (const call of turn.tool_calls ?? []) {
    chars += call.function.name.length + call.function.arguments.length + 20;
  }
  return Math.ceil(chars / 4) + 8;
}

export function estimateHistoryTokens(history: HistoryTurn[]): number {
  return history.reduce((sum, turn) => sum + estimateTurnTokens(turn), 0);
}

/** A segment starts at each user turn and carries its tool exchange with it. */
function segmentsOf(history: HistoryTurn[]): HistoryTurn[][] {
  const segments: HistoryTurn[][] = [];
  for (const turn of history) {
    if (turn.role === "user" || segments.length === 0) segments.push([]);
    segments[segments.length - 1].push(turn);
  }
  return segments;
}

/**
 * Keep the most recent complete exchanges that fit the budget. The last
 * exchange is always kept, and a tool round is never split from its question.
 */
export function windowHistory(
  history: HistoryTurn[],
  budgetTokens: number,
): { turns: HistoryTurn[]; omittedSegments: number } {
  const segments = segmentsOf(history);
  if (segments.length === 0) return { turns: [], omittedSegments: 0 };
  if (budgetTokens <= 0) {
    return { turns: segments[segments.length - 1], omittedSegments: segments.length - 1 };
  }

  let total = 0;
  let keep = 0;
  for (let i = segments.length - 1; i >= 0; i--) {
    const tokens = estimateHistoryTokens(segments[i]);
    if (keep > 0 && total + tokens > budgetTokens) break;
    total += tokens;
    keep += 1;
  }

  return {
    turns: segments.slice(segments.length - keep).flat(),
    omittedSegments: segments.length - keep,
  };
}

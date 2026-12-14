import { readFile } from "node:fs/promises";

export type EvalCase = {
  id: string;
  name?: string;
  files: { path: string; content: string }[];
  question: string;
  answer?: string;
  answerContains?: string[];
  mode: "ask" | "audit";
};

export type EvalCaseResult = {
  id: string;
  name?: string;
  question: string;
  answer: string;
  pass: boolean | null;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
};

/** One JSONL line → a case. Returns null for malformed lines. */
export function parseEvalLine(line: string, index: number): EvalCase | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw.question !== "string") return null;
  if (raw.files !== undefined && !Array.isArray(raw.files)) return null;

  const files = (raw.files ?? []).flatMap((entry) => {
    const file = entry as { path?: unknown; content?: unknown };
    return typeof file?.path === "string" && typeof file.content === "string"
      ? [{ path: file.path, content: file.content }]
      : [];
  });
  return {
    id: typeof raw.id === "string" ? raw.id : `case-${index}`,
    name: typeof raw.name === "string" ? raw.name : undefined,
    files,
    question: raw.question,
    answer: typeof raw.answer === "string" ? raw.answer : undefined,
    answerContains: Array.isArray(raw.answerContains)
      ? raw.answerContains.filter((item): item is string => typeof item === "string")
      : undefined,
    mode: raw.mode === "audit" ? "audit" : "ask",
  };
}

export async function loadEvalDataset(
  path: string,
): Promise<{ cases: EvalCase[]; invalid: number }> {
  const text = await readFile(path, "utf8");
  const cases: EvalCase[] = [];
  let invalid = 0;
  text.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    const parsed = parseEvalLine(line, index);
    if (parsed) cases.push(parsed);
    else invalid += 1;
  });
  return { cases, invalid };
}

export function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Substring scoring by default (robust to phrasing), exact match when only an
 * answer is given. Returns null when the case has no expectation.
 */
export function scoreAnswer(
  expected: Pick<EvalCase, "answer" | "answerContains">,
  actual: string,
): boolean | null {
  const normalized = normalize(actual);
  if (expected.answerContains?.length) {
    return expected.answerContains.every((needle) =>
      normalized.includes(normalize(needle)),
    );
  }
  if (expected.answer) {
    const target = normalize(expected.answer);
    return normalized === target || normalized.includes(target);
  }
  return null;
}

export function summarize(results: EvalCaseResult[]): {
  total: number;
  scored: number;
  passed: number;
  accuracy: number | null;
} {
  const scored = results.filter((result) => result.pass !== null);
  const passed = scored.filter((result) => result.pass === true);
  return {
    total: results.length,
    scored: scored.length,
    passed: passed.length,
    accuracy: scored.length > 0 ? passed.length / scored.length : null,
  };
}

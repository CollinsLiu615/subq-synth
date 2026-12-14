import type { Locale } from "./types";
import type { ManifestEntry } from "./auto-context";
import { summarizeManifest } from "./auto-context";
import { formatTokens } from "./usage";

/** Bound the total preview text shipped in the planner prompt. */
const MAX_PREVIEW_CHARS = 1_000_000;

const PLAN_SYSTEM = `You are the context planner inside SubQ Synth, a long-context harness for SubQ Savant. You receive an inventory of a repository and a token budget, and you decide which files should be read verbatim by the analysis model. You never summarize file contents and you never invent paths: you only select from the manifest. Optimize for understanding architecture, data flow, entry points, tests and project conventions within the budget.`;

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    keep: { type: "array", items: { type: "string" } },
    groups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          decision: { type: "string", enum: ["keep", "partial", "drop"] },
          reason: { type: "string" },
        },
        required: ["name", "decision", "reason"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
  },
  required: ["keep", "groups", "summary"],
  additionalProperties: false,
} as const;

export type Plan = {
  keep: string[];
  groups: { name: string; decision: string; reason: string }[];
  summary: string;
};

export function buildPlanMessages(input: {
  entries: ManifestEntry[];
  budget: number;
  rules: string[];
  locale: Locale;
}): { role: "system" | "user"; content: string }[] {
  const { entries, budget, rules, locale } = input;
  const groups = summarizeManifest(entries);
  const total = entries.reduce((sum, entry) => sum + entry.tokens, 0);

  const groupLines = groups
    .slice(0, 80)
    .map((g) => `- ${g.name}: ${g.files} files, ~${formatTokens(g.tokens)} tokens`)
    .join("\n");

  let previewChars = 0;
  const manifestLines = entries
    .map((entry) => {
      const preview = entry.preview?.replace(/\s+/g, " ").trim();
      if (preview && previewChars + preview.length <= MAX_PREVIEW_CHARS) {
        previewChars += preview.length;
        return `${entry.path}\t${entry.tokens}\t${preview}`;
      }
      return `${entry.path}\t${entry.tokens}`;
    })
    .join("\n");

  const instructions =
    locale === "zh"
      ? `请挑选最适合放进上下文窗口的文件，总 token 不超过 ${budget}。
优先：源代码、入口、核心模块、测试、构建/配置文件、解释架构的文档。
规则文件（${rules.join(", ") || "无"}）必须保留。
避免：生成物、压缩产物、纯数据、重复实现、与项目理解无关的资源。
keep 按重要性从高到低排序；groups 里说明每个顶层目录的去留理由；summary 用简体中文写一两句总体策略。只输出 JSON。`
      : `Select the files that best fit in the context window, totaling no more than ${budget} tokens.
Prefer: source code, entry points, core modules, tests, build/config files, docs that explain architecture.
Rules files (${rules.join(", ") || "none"}) must be kept.
Avoid: generated artifacts, minified assets, pure data dumps, duplicated implementations, unrelated assets.
Order keep from most to least important; use groups to explain the decision for each top-level directory; write one or two sentences of strategy in summary. Output JSON only.`;

  return [
    { role: "system", content: PLAN_SYSTEM },
    {
      role: "user",
      content: `Repository inventory: ${entries.length} files, ~${formatTokens(total)} tokens total.
Top-level groups:
${groupLines}

${instructions}

Manifest (path<TAB>estimated tokens):
${manifestLines}`,
    },
  ];
}

/**
 * Parse a planner reply. Providers with JSON-schema support return clean JSON;
 * others may wrap it in fences or prose, so the first JSON object is extracted.
 */
export function parsePlan(text: string): Plan | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const candidates = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(cleaned.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const raw = JSON.parse(candidate) as Record<string, unknown>;
      const keep = Array.isArray(raw.keep)
        ? raw.keep.filter((path): path is string => typeof path === "string")
        : [];
      const groups = Array.isArray(raw.groups)
        ? raw.groups.flatMap((group) => {
            const g = group as Record<string, unknown>;
            return typeof g?.name === "string"
              ? [
                  {
                    name: g.name,
                    decision: typeof g.decision === "string" ? g.decision : "",
                    reason: typeof g.reason === "string" ? g.reason : "",
                  },
                ]
              : [];
          })
        : [];
      const summary = typeof raw.summary === "string" ? raw.summary : "";
      if (keep.length === 0) continue;
      return { keep, groups, summary };
    } catch {
      // try the next candidate
    }
  }
  return null;
}

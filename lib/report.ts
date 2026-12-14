/**
 * Pull the follow-up questions the model wrote into a synthesis report so the
 * chat empty state can offer repo-specific prompts instead of generic ones.
 */
const HEADING =
  /^#{1,6}\s*(suggested questions|next questions|建议追问的问题|建议问题|可以继续追问)\s*$/im;

export function extractSuggestedQuestions(report: string): string[] {
  if (!report) return [];
  const match = HEADING.exec(report);
  if (!match) return [];

  const rest = report.slice(match.index + match[0].length);
  const nextHeading = rest.search(/^#{1,6}\s/m);
  const section = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;

  const questions: string[] = [];
  for (const line of section.split("\n")) {
    const item = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (!item) continue;
    const text = item[1].replace(/[*_`]/g, "").trim();
    if (text.length < 4) continue;
    questions.push(text.length > 300 ? `${text.slice(0, 300)}…` : text);
    if (questions.length >= 6) break;
  }
  return questions;
}

/**
 * Rough language of generated content. UI strings switch instantly, but a
 * report is model output written in the language used when it was generated.
 */
export function detectLanguage(text: string): "zh" | "en" | "unknown" {
  let cjk = 0;
  let latin = 0;
  for (const char of text) {
    if (/[\u3400-\u9fff]/.test(char)) cjk += 1;
    else if (/[a-zA-Z]/.test(char)) latin += 1;
  }
  if (cjk === 0 && latin === 0) return "unknown";
  if (cjk === 0) return "en";
  if (latin === 0) return "zh";
  return cjk / (cjk + latin) > 0.15 ? "zh" : "en";
}

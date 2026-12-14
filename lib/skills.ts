import type { MessageKey } from "./i18n";

/**
 * Built-in capability packs. A skill only changes the variable final turn
 * (never the cached prefix), so switching one never invalidates the cache.
 */
export type SkillId = "none" | "review" | "security" | "tests" | "explain" | "refactor";

export type BuiltinSkill = {
  id: SkillId;
  labelKey: MessageKey;
  hintKey: MessageKey;
  instruction: string;
};

export const SKILLS: BuiltinSkill[] = [
  {
    id: "none",
    labelKey: "skill.none",
    hintKey: "skill.none.hint",
    instruction: "",
  },
  {
    id: "review",
    labelKey: "skill.review",
    hintKey: "skill.review.hint",
    instruction:
      "Act as a senior code reviewer: correctness first, then edge cases, then security, then style. Cite file paths and line numbers and rank findings by severity.",
  },
  {
    id: "security",
    labelKey: "skill.security",
    hintKey: "skill.security.hint",
    instruction:
      "Act as a security auditor: trace untrusted input, injection, path traversal, secret handling, authentication and authorization. Rank findings by severity and cite the exact code.",
  },
  {
    id: "tests",
    labelKey: "skill.tests",
    hintKey: "skill.tests.hint",
    instruction:
      "Focus on tests: identify untested behavior, then propose or write focused tests that follow the repository's existing test style.",
  },
  {
    id: "explain",
    labelKey: "skill.explain",
    hintKey: "skill.explain.hint",
    instruction:
      "Explain the relevant code so a new maintainer can follow the data flow. Cite exact files and keep the explanation concrete.",
  },
  {
    id: "refactor",
    labelKey: "skill.refactor",
    hintKey: "skill.refactor.hint",
    instruction:
      "Propose a minimal, behavior-preserving refactor. Call out any public API change explicitly and keep the diff small.",
  },
];

export function skillInstruction(id: SkillId): string {
  return SKILLS.find((skill) => skill.id === id)?.instruction ?? "";
}

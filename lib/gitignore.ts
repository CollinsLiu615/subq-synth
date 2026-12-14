import type { IngestedFile } from "./types";

export type IgnoreRule = {
  /** Directory of the .gitignore file, relative to the import root ("" = root). */
  base: string;
  source: string;
  pattern: RegExp;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
};

function globToRegExp(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        out += ".*";
        i++;
        if (pattern[i + 1] === "/") i++;
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return new RegExp(`^${out}$`);
}

/** Parse every .gitignore in the ingested set into ordered rules. */
export function parseGitignore(files: IngestedFile[]): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const file of files) {
    if (!/(^|\/)\.gitignore$/.test(file.path)) continue;
    const base = file.path.split("/").slice(0, -1).join("/");
    for (const rawLine of file.content.split("\n")) {
      let line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      let negated = false;
      if (line.startsWith("!")) {
        negated = true;
        line = line.slice(1);
      }
      let dirOnly = false;
      if (line.endsWith("/")) {
        dirOnly = true;
        line = line.slice(0, -1);
      }
      let anchored = false;
      if (line.startsWith("/")) {
        anchored = true;
        line = line.slice(1);
      }
      line = line.replace(/^\/+/, "");
      if (!line) continue;
      rules.push({
        base,
        source: line,
        pattern: globToRegExp(line),
        negated,
        dirOnly,
        anchored: anchored || line.includes("/"),
      });
    }
  }
  return rules;
}

function relativeTo(base: string, path: string): string | null {
  if (!base) return path;
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null;
}

/** Last matching rule wins, like git. */
export function isIgnoredByGitignore(rules: IgnoreRule[], filePath: string): boolean {
  let ignored = false;
  for (const rule of rules) {
    const relative = relativeTo(rule.base, filePath);
    if (relative === null) continue;
    const segments = relative.split("/");
    let matched = false;
    for (let i = 1; i <= segments.length && !matched; i++) {
      const isDir = i < segments.length;
      if (rule.dirOnly && !isDir) continue;
      const candidate = segments.slice(0, i).join("/");
      matched = rule.anchored
        ? rule.pattern.test(candidate)
        : rule.pattern.test(segments[i - 1]) || rule.pattern.test(candidate);
    }
    if (matched) ignored = !rule.negated;
  }
  return ignored;
}

/** Convenience: filter a batch and say how many files were ignored. */
export function applyGitignore(
  files: IngestedFile[],
  allFiles: IngestedFile[],
): { kept: IngestedFile[]; ignored: number } {
  const rules = parseGitignore(allFiles);
  if (rules.length === 0) return { kept: files, ignored: 0 };
  const kept = files.filter((file) => !isIgnoredByGitignore(rules, file.path));
  return { kept, ignored: files.length - kept.length };
}

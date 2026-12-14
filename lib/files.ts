import { fingerprint, isRulesFile } from "./context";
import type { IngestedFile, IngestResult, RejectedFile } from "./types";

/** Per-file cap. SubQ's 4M-token window is the real ceiling, not this number. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Whole-workspace cap (16 MB ≈ 4M tokens of typical source text). */
export const MAX_TOTAL_BYTES = 16 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts",
  ".json", ".jsonc", ".md", ".mdx", ".txt", ".rst",
  ".css", ".scss", ".sass", ".less", ".html", ".htm", ".xml", ".svg",
  ".py", ".pyi", ".go", ".rs", ".java", ".kt", ".kts", ".scala",
  ".c", ".h", ".cc", ".cpp", ".hpp", ".cs", ".rb", ".php", ".swift",
  ".sh", ".bash", ".zsh", ".fish", ".ps1", ".sql", ".graphql", ".gql",
  ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".properties",
  ".csv", ".tsv", ".log", ".tex", ".org", ".adoc", ".ipynb", ".docx",
  ".vue", ".svelte", ".astro", ".dart", ".ex", ".exs", ".erl", ".hs",
  ".lua", ".r", ".jl", ".clj", ".elm", ".zig", ".proto", ".tf", ".hcl",
]);

const ALLOWED_BASENAMES = new Set([
  "Dockerfile", "Makefile", "Procfile", "Gemfile", "Rakefile",
  "LICENSE", "README", "CHANGELOG", "AUTHORS", "NOTICE",
  "AGENTS.md", "CLAUDE.md", ".cursorrules", ".windsurfrules", "GEMINI.md",
  "RULES.md", "CONTRIBUTING.md", "CODEOWNERS", "OWNERS",
  // Config/dotfiles that explain how a project is built.
  ".gitignore", ".gitattributes", ".editorconfig", ".nvmrc", ".babelrc",
  ".eslintrc", ".prettierrc", ".prettierignore", ".dockerignore", ".browserslistrc",
  "go.mod", "go.work", "Podfile", "Jenkinsfile", "Fastfile", "Brewfile",
  "Vagrantfile", "Justfile", "Tiltfile", "CMakeLists.txt", "requirements.txt",
  "Pipfile", "mix.exs",
]);

/** Artifact directories that are never source, at any depth. */
const ALWAYS_IGNORED_DIRS = new Set([
  "node_modules", ".git", ".next", ".nuxt", ".svelte-kit", "coverage",
  ".coverage", ".venv", "venv", "__pycache__", ".idea", ".vscode", ".turbo",
  ".cache", ".npm-cache", ".out", ".parcel-cache", ".pytest_cache",
  ".mypy_cache", ".ruff_cache", "Pods", "DerivedData", ".gradle", ".terraform",
  // Harness checkpoints and state must never be ingested.
  ".subq",
]);

/** Names that are build output at the repo root but legitimate source deeper. */
const ROOT_IGNORED_DIRS = new Set([
  "dist", "build", "out", "target", "vendor", "tmp", "temp", "env",
]);

const IGNORED_FILES = new Set([
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb",
  "composer.lock", "Cargo.lock", "poetry.lock", "Gemfile.lock",
  ".DS_Store", "Thumbs.db",
]);

/** Secret-bearing files must never enter a long-context request by accident. */
const SECRET_PATTERNS = [
  /(^|\/)\.env($|\.)/i,
  /(^|\/)\.envrc$/i,
  /(^|\/)\.ssh\//i,
  /(^|\/)\.aws\//i,
  /(^|\/)\.gnupg\//i,
  /(^|\/)\.docker\/config\.json$/i,
  /(^|\/)\.(npmrc|netrc|git-credentials)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.|$)/i,
  /(^|\/)[^/]*\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)secrets?\.(json|ya?ml|toml|ini)$/i,
  /(^|\/)credentials?\.(json|ya?ml|toml|ini|xml)$/i,
];

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz",
  ".tar", ".tgz", ".mp4", ".mov", ".mp3", ".wav", ".woff", ".woff2",
  ".ttf", ".otf", ".eot", ".wasm", ".so", ".dylib", ".dll", ".exe",
  ".class", ".jar", ".bin", ".lockb", ".db", ".sqlite",
]);

function extOf(path: string): string {
  const base = path.split("/").pop() ?? path;
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

function baseOf(path: string): string {
  return path.split("/").pop() ?? path;
}

function segments(path: string): string[] {
  return path.split("/").filter(Boolean);
}

export function isSecretPath(path: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(path));
}

export function isIgnoredPath(path: string): boolean {
  const parts = segments(path);
  if (parts.some((part) => ALWAYS_IGNORED_DIRS.has(part))) return true;
  // e.g. build/ at the root is output, src/build/ is source.
  if (parts.length > 1 && ROOT_IGNORED_DIRS.has(parts[0])) return true;
  return IGNORED_FILES.has(baseOf(path));
}

export type FileVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Decide whether a single path may enter the context. Pure and testable;
 * the UI shows the returned reason so nothing is dropped silently.
 */
export function shouldIncludeFile(path: string, size: number): FileVerdict {
  if (!path || size <= 0) return { ok: false, reason: "empty file" };
  if (isSecretPath(path)) return { ok: false, reason: "secret-bearing path" };
  if (isIgnoredPath(path)) return { ok: false, reason: "ignored directory or lockfile" };
  if (size > MAX_FILE_BYTES) {
    return { ok: false, reason: `larger than ${Math.round(MAX_FILE_BYTES / 1024)} KB` };
  }
  const ext = extOf(path);
  if (ext && BINARY_EXTENSIONS.has(ext)) return { ok: false, reason: "binary file" };
  const base = baseOf(path);
  if (ALLOWED_BASENAMES.has(base) || base.startsWith("Dockerfile")) {
    return { ok: true };
  }
  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    return { ok: false, reason: `extension ${ext} not in text whitelist` };
  }
  if (!ext) {
    return { ok: false, reason: "unknown extensionless file" };
  }
  if (ext === ".map" || base.endsWith(".min.js") || base.endsWith(".min.css")) {
    return { ok: false, reason: "generated/minified artifact" };
  }
  return { ok: true };
}

/**
 * Append new files to the current batch, enforcing the cumulative byte cap.
 * Re-uploading the same path replaces the old copy instead of duplicating it.
 */
export function appendFiles(
  existing: IngestedFile[],
  incoming: IngestedFile[],
  maxTotal = MAX_TOTAL_BYTES,
): IngestResult {
  const byPath = new Map(existing.map((f) => [f.path, f]));
  const rejected: RejectedFile[] = [];
  let overflow = false;
  let currentTotal = existing.reduce((sum, f) => sum + f.bytes, 0);

  for (const file of incoming) {
    const previous = byPath.get(file.path);
    const delta = previous ? file.bytes - previous.bytes : file.bytes;
    if (currentTotal + delta > maxTotal) {
      overflow = true;
      rejected.push({
        path: file.path,
        reason: `total context would exceed ${(maxTotal / (1024 * 1024)).toFixed(0)} MB`,
      });
      continue;
    }
    const verdict = shouldIncludeFile(file.path, file.bytes);
    if (!verdict.ok) {
      rejected.push({ path: file.path, reason: verdict.reason });
      continue;
    }
    byPath.set(file.path, file);
    currentTotal += delta;
  }

  const files = [...byPath.values()];
  return {
    files,
    rejected,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
    overflow,
  };
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Name a fresh workspace after the first folder segment when a whole folder
 * was dropped (all paths share it). Returns null for flat file selections.
 */
export function inferWorkspaceName(paths: string[]): string | null {
  if (paths.length === 0) return null;
  const parts = paths[0].split("/");
  if (parts.length < 2) return null;
  const root = parts[0];
  if (!root) return null;
  return paths.every((path) => path.startsWith(`${root}/`)) ? root : null;
}

/**
 * Cheap value heuristic for manual "fit to window" selection. It is explicit
 * that this is a heuristic: the AI planner is the smart path.
 */
export function scoreFile(path: string): number {
  const base = baseOf(path).toLowerCase();
  const lower = path.toLowerCase();
  let score = 0;
  if (isRulesFile(path)) score += 100;
  if (base === "readme.md" || base === "readme") score += 80;
  if (
    ["package.json", "tsconfig.json", "go.mod", "cargo.toml", "pyproject.toml", "makefile", "dockerfile"].includes(base)
  ) {
    score += 60;
  }
  if (/(^|\/)(index|main|app|server|route|cli)\.(ts|tsx|js|jsx|py|go|rs)$/.test(lower)) score += 50;
  if (/(^|\/)(src|lib|app|core|internal)\//.test(lower)) score += 20;
  if (/(^|\/)(test|tests|spec|__tests__|fixtures?|mocks?)\//.test(lower)) score -= 30;
  if (lower.endsWith(".md") || /(^|\/)(docs?|examples?)\//.test(lower)) score -= 20;
  if (/(^|\/)(vendor|generated|dist|build)\//.test(lower)) score -= 50;
  return score;
}

export type DuplicateGroup = { keep: string; duplicates: string[] };

/**
 * Exact duplicates only: identical bytes means dropping the extra copies is
 * lossless, which is the one honest way to make the context denser.
 */
export function findDuplicateGroups(files: IngestedFile[]): DuplicateGroup[] {
  const buckets = new Map<string, IngestedFile[]>();
  for (const file of files) {
    const key = `${file.bytes}:${fingerprint(file.content)}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(file);
    buckets.set(key, bucket);
  }

  const groups: DuplicateGroup[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    const seen: IngestedFile[] = [];
    for (const file of bucket) {
      // Hash collisions are ruled out by an exact content comparison.
      const twin = seen.find((candidate) => candidate.content === file.content);
      if (!twin) {
        seen.push(file);
        continue;
      }
      const group = groups.find((candidate) => candidate.keep === twin.path);
      if (group) group.duplicates.push(file.path);
      else groups.push({ keep: twin.path, duplicates: [file.path] });
    }
  }
  return groups;
}

"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Copy, FileText, Pencil, Search, Trash2, X } from "lucide-react";
import { GlassButton } from "./Glass";
import { estimateTokens, fingerprint, isRulesFile } from "@/lib/context";
import { byteLength, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from "@/lib/files";
import { useSynthStore } from "@/lib/store";
import { useI18n } from "@/lib/use-i18n";
import { useEscape } from "@/lib/use-escape";
import { cn } from "@/lib/cn";
import { formatBytes, formatTokens } from "@/lib/usage";

const PAGE_LINES = 2000;

export function FileDetailDrawer() {
  const path = useSynthStore((s) => s.fileDetailPath);
  const targetLine = useSynthStore((s) => s.fileDetailLine);
  const files = useSynthStore((s) => s.files);
  const setPath = useSynthStore((s) => s.setFileDetailPath);
  const setFiles = useSynthStore((s) => s.setFiles);
  const { t } = useI18n();

  const file = files.find((f) => f.path === path);
  const [query, setQuery] = useState("");
  // A window over the file, not a prefix of it: jumping to line 19k must not
  // render 19k rows.
  const [viewStart, setViewStart] = useState(() =>
    targetLine ? Math.max(0, targetLine - 21) : 0,
  );
  const [viewCount, setViewCount] = useState(PAGE_LINES);
  const [focusLine, setFocusLine] = useState<number | null>(targetLine);
  const [jump, setJump] = useState("");
  const [copied, setCopied] = useState<"path" | "content" | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  // Escape first discards an unsaved edit, then closes the drawer.
  useEscape(Boolean(path), () => {
    if (editing) setEditing(false);
    else setPath(null);
  });

  const lines = useMemo(() => (file ? file.content.split("\n") : []), [file]);
  const viewEnd = Math.min(lines.length, viewStart + viewCount);
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) return [];
    return lines.reduce<number[]>((acc, line, index) => {
      if (line.toLowerCase().includes(needle)) acc.push(index);
      return acc;
    }, []);
  }, [lines, needle]);

  useEffect(() => {
    if (matches.length === 0) return;
    document.getElementById("file-first-match")?.scrollIntoView?.({ block: "center" });
  }, [matches]);

  // A reference like src/a.ts:42 (or a jump) opens the drawer at that line.
  useEffect(() => {
    if (!focusLine) return;
    document.getElementById("file-target-line")?.scrollIntoView?.({ block: "center" });
  }, [focusLine, viewStart, path]);

  const jumpToLine = () => {
    const line = Number(jump);
    if (!Number.isInteger(line) || line < 1) return;
    setFocusLine(line);
    setViewStart(Math.max(0, line - 21));
    setViewCount(PAGE_LINES);
  };

  const onSearchChange = (value: string) => {
    setQuery(value);
    const search = value.trim().toLowerCase();
    if (!search) return;
    const first = lines.findIndex((line) => line.toLowerCase().includes(search));
    if (first >= 0) {
      setViewStart(Math.max(0, first - 20));
      setViewCount(PAGE_LINES);
    }
  };

  if (!path || !file) return null;

  const copy = async (kind: "path" | "content") => {
    try {
      await navigator.clipboard.writeText(kind === "path" ? file.path : file.content);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1200);
    } catch {
      setCopied(null);
    }
  };

  const ext = file.path.split(".").pop()?.toLowerCase() ?? "text";

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
        onClick={() => {
          // Do not throw away an unsaved edit on a stray backdrop click.
          if (editing) setEditing(false);
          else setPath(null);
        }}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("file.title")}
        className="drawer-in relative flex h-full w-full max-w-[560px] flex-col border-l border-[var(--line)] bg-[var(--panel)] shadow-2xl"
      >
        <div className="flex items-start gap-2 border-b border-[var(--line)] px-4 py-3">
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-[12px] text-[var(--ink)]" title={file.path}>
              {file.path}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--faint)]">
              <Chip>{ext}</Chip>
              <Chip>
                {lines.length} {t("file.lines")}
              </Chip>
              <Chip>{formatBytes(file.bytes)}</Chip>
              <Chip>
                {formatTokens(estimateTokens(file.content))} {t("file.tokens")}
              </Chip>
              {isRulesFile(file.path) ? (
                <Chip accent>{t("file.rules")}</Chip>
              ) : null}
            </div>
          </div>
          <button
            onClick={() => setPath(null)}
            className="rounded-lg p-1.5 text-[var(--faint)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]"
            aria-label={t("common.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-4 py-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--faint)]" />
            <input
              value={query}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={t("file.search")}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-2)] py-1.5 pl-8 pr-2 text-xs text-[var(--ink)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]/50"
            />
          </div>
          <span className="w-24 text-right font-mono text-[11px] text-[var(--faint)]">
            {needle
              ? matches.length
                ? t("file.matches", { count: matches.length })
                : t("file.noMatches")
              : ""}
          </span>
          <div className="flex items-center gap-1">
            <input
              value={jump}
              onChange={(event) => setJump(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") jumpToLine();
              }}
              inputMode="numeric"
              placeholder={t("file.linePlaceholder")}
              aria-label={t("file.goToLine")}
              className="w-16 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-1.5 text-[11px] text-[var(--ink)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]/50"
            />
            <button
              onClick={jumpToLine}
              className="text-[11px] text-[var(--accent)] hover:underline"
            >
              {t("file.go")}
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-[var(--panel-2)] px-2 py-2">
          {editing ? (
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              aria-label={file.path}
              className="h-full min-h-[320px] w-full resize-none bg-transparent p-2 font-mono text-[12px] leading-[1.6] text-[var(--ink)] outline-none"
            />
          ) : (
            <>
              <div className="font-mono text-[12px] leading-[1.6]">
                {lines.slice(viewStart, viewEnd).map((line, offset) => {
                  const index = viewStart + offset;
                  const isMatch = needle !== "" && line.toLowerCase().includes(needle);
                  const firstMatch = isMatch && matches[0] === index;
                  return (
                    <div
                      key={index}
                      id={
                        focusLine === index + 1
                          ? "file-target-line"
                          : firstMatch
                            ? "file-first-match"
                            : undefined
                      }
                      className={cn(
                        "flex gap-3",
                        isMatch && "rounded bg-[var(--accent)]/[0.08]",
                        focusLine === index + 1 &&
                          "bg-[var(--accent)]/[0.16] ring-1 ring-[var(--accent)]/30",
                      )}
                    >
                      <span className="w-10 shrink-0 select-none pr-1 text-right text-[var(--faint)]/60">
                        {index + 1}
                      </span>
                      <span className="min-w-0 whitespace-pre-wrap break-words text-[var(--ink)]/90">
                        {needle ? highlight(line, needle) : line || " "}
                      </span>
                    </div>
                  );
                })}
              </div>
              {lines.length > PAGE_LINES ? (
                <div className="flex flex-wrap items-center justify-center gap-2 py-3 font-mono text-[11px] text-[var(--faint)]">
                  <span>
                    {t("file.range", {
                      from: viewStart + 1,
                      to: viewEnd,
                      total: lines.length,
                    })}
                  </span>
                  {viewEnd < lines.length ? (
                    <GlassButton
                      size="sm"
                      onClick={() => setViewCount((n) => n + PAGE_LINES)}
                    >
                      {t("file.showMore", {
                        count: Math.min(PAGE_LINES, lines.length - viewEnd),
                      })}
                    </GlassButton>
                  ) : null}
                  {viewStart > 0 ? (
                    <GlassButton
                      size="sm"
                      onClick={() => {
                        setViewStart(0);
                        setViewCount(PAGE_LINES);
                      }}
                    >
                      {t("file.backToTop")}
                    </GlassButton>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-2.5">
          {editing ? (
            <>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--faint)]">
                {file.path}
              </span>
              <GlassButton
                size="sm"
                onClick={() => {
                  setEditing(false);
                  setSaveError(null);
                }}
              >
                {t("common.cancel")}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="primary"
                onClick={() => {
                  const bytes = byteLength(draft);
                  const total = files.reduce(
                    (sum, f) => sum + (f.path === file.path ? bytes : f.bytes),
                    0,
                  );
                  if (bytes > MAX_FILE_BYTES) {
                    setSaveError(t("file.tooLarge"));
                    return;
                  }
                  if (total > MAX_TOTAL_BYTES) {
                    setSaveError(t("file.workspaceTooLarge"));
                    return;
                  }
                  setFiles(
                    files.map((f) =>
                      f.path === file.path
                        ? {
                            ...f,
                            content: draft,
                            bytes,
                            hash: fingerprint(draft),
                            tokens: estimateTokens(draft),
                          }
                        : f,
                    ),
                  );
                  setSaveError(null);
                  setEditing(false);
                }}
              >
                <Check className="h-3.5 w-3.5" />
                {t("common.save")}
              </GlassButton>
            </>
          ) : (
            <>
              <GlassButton size="sm" onClick={() => void copy("path")}>
                {copied === "path" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {t("file.copyPath")}
              </GlassButton>
              <GlassButton size="sm" onClick={() => void copy("content")}>
                {copied === "content" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {t("file.copyContent")}
              </GlassButton>
              <GlassButton
                size="sm"
                onClick={() => {
                  setDraft(file.content);
                  setSaveError(null);
                  setEditing(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                {t("common.edit")}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="danger"
                className="ml-auto"
                onClick={() => {
                  setFiles(files.filter((f) => f.path !== file.path));
                  setPath(null);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("common.remove")}
              </GlassButton>
            </>
          )}
        </div>
        {saveError ? (
          <p className="border-t border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-1.5 text-[11px] text-[var(--danger)]">
            {saveError}
          </p>
        ) : null}
      </aside>
    </div>
  );
}

function Chip({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={
        accent
          ? "rounded border border-[var(--ok)]/30 bg-[var(--ok)]/10 px-1 py-0.5 text-[var(--ok)]"
          : "rounded border border-[var(--line)] bg-[var(--panel-2)] px-1 py-0.5"
      }
    >
      {children}
    </span>
  );
}

function highlight(line: string, needle: string): ReactNode {
  const lower = line.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  for (;;) {
    const index = lower.indexOf(needle, cursor);
    if (index === -1) {
      parts.push(line.slice(cursor));
      break;
    }
    if (index > cursor) parts.push(line.slice(cursor, index));
    parts.push(
      <mark
        key={key++}
        className="rounded bg-[var(--accent)]/25 px-0.5 text-[var(--ink)]"
      >
        {line.slice(index, index + needle.length)}
      </mark>,
    );
    cursor = index + needle.length;
  }
  return parts;
}

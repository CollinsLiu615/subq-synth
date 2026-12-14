"use client";

import { useMemo, useState } from "react";
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderClosed,
  FolderOpen,
  MinusSquare,
  Square,
  X,
} from "lucide-react";
import { VirtualList } from "./VirtualList";
import { useI18n } from "@/lib/use-i18n";
import { formatBytes } from "@/lib/usage";
import {
  buildFileTree,
  collectFiles,
  flattenTree,
  selectionState,
  type FlatRow,
} from "@/lib/file-tree";
import type { IngestedFile } from "@/lib/types";

const ROW_HEIGHT = 30;

/**
 * Virtualized workspace file tree: directory-level tri-state selection,
 * expandable folders and a flat filtered mode.
 */
export function FileList({
  files,
  selected,
  onToggle,
  onSelectMany,
  onOpen,
  onRemove,
  filter,
}: {
  files: IngestedFile[];
  selected: string[];
  onToggle: (path: string) => void;
  onSelectMany: (paths: string[], select: boolean) => void;
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
  filter: string;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const tree = useMemo(() => buildFileTree(files), [files]);
  const needle = filter.trim().toLowerCase();

  const rows: FlatRow[] = useMemo(() => {
    if (needle) {
      return files
        .filter((file) => file.path.toLowerCase().includes(needle))
        .map((file) => ({
          name: file.path,
          path: file.path,
          isFile: true,
          bytes: file.bytes,
          files: 1,
          children: [],
          depth: 0,
        }));
    }
    return flattenTree(tree, expanded);
  }, [needle, files, tree, expanded]);

  const toggleExpand = (path: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <VirtualList
      items={rows}
      rowHeight={ROW_HEIGHT}
      height={256}
      className="mt-2 pr-1"
      render={(row) => {
        const state = row.isFile
          ? selectedSet.has(row.path)
            ? "all"
            : "none"
          : selectionState(row, selectedSet);
        const dirFiles = row.isFile ? [row.path] : collectFiles(row);
        return (
          <div
            className="group mb-1 flex h-[26px] items-center gap-1.5 border border-[var(--line)] bg-[var(--panel-2)] px-1.5 transition hover:border-[var(--accent)]/30"
            style={{ marginLeft: Math.min(row.depth, 10) * 10 }}
          >
            {row.isFile ? null : (
              <button
                onClick={() => toggleExpand(row.path)}
                className="shrink-0 text-[var(--faint)] transition hover:text-[var(--ink)]"
                aria-label={row.path}
                aria-expanded={expanded.has(row.path)}
              >
                {expanded.has(row.path) ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
            )}

            <button
              onClick={() => {
                if (row.isFile) onToggle(row.path);
                else onSelectMany(dirFiles, state !== "all");
              }}
              className="shrink-0 text-[var(--faint)] transition hover:text-[var(--accent)]"
              aria-pressed={state === "all"}
              aria-label={
                row.isFile ? t("ingest.toggleFile", { path: row.path }) : row.path
              }
            >
              {state === "all" ? (
                <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
              ) : state === "some" ? (
                <MinusSquare className="h-3.5 w-3.5 text-[var(--accent)]/70" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
            </button>

            {row.isFile ? (
              <>
                <button
                  onClick={() => onOpen(row.path)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  title={row.path}
                >
                  <FileText className="h-3 w-3 shrink-0 text-[var(--faint)]" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--ink)]/85">
                    {row.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--faint)]">
                    {formatBytes(row.bytes)}
                  </span>
                </button>
                <button
                  onClick={() => onRemove(row.path)}
                  className="shrink-0 p-0.5 text-[var(--faint)] opacity-0 transition hover:text-[var(--danger)] group-hover:opacity-100"
                  aria-label={t("ingest.removeFile", { path: row.path })}
                >
                  <X className="h-3 w-3" />
                </button>
              </>
            ) : (
              <button
                onClick={() => toggleExpand(row.path)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                {expanded.has(row.path) ? (
                  <FolderOpen className="h-3 w-3 shrink-0 text-[var(--accent)]/70" />
                ) : (
                  <FolderClosed className="h-3 w-3 shrink-0 text-[var(--faint)]" />
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--muted)]">
                  {row.name}/
                </span>
                <span className="shrink-0 font-mono text-[11px] text-[var(--faint)]">
                  {row.files}
                </span>
              </button>
            )}
          </div>
        );
      }}
    />
  );
}

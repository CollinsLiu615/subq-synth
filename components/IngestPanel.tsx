"use client";

import { useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  Check,
  Circle,
  Database,
  FolderOpen,
  Loader2,
  Minus,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { GlassButton } from "./Glass";
import { CollapsibleSection } from "./CollapsibleSection";
import { FileList } from "./FileList";
import { FolderPickerDialog } from "./FolderPickerDialog";
import { autoSynthesize, cancelActiveRequest, synthesize } from "@/lib/actions";
import { detectRulesFiles, estimateTokens } from "@/lib/context";
import { hashesOf, pendingContextChanges } from "@/lib/context-update";
import { applyGitignore } from "@/lib/gitignore";
import { collectFromDataTransfer, collectFromFileList } from "@/lib/drop";
import {
  appendFiles,
  findDuplicateGroups,
  inferWorkspaceName,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  scoreFile,
} from "@/lib/files";
import { contextBudgetOf, contextWindowOf, pricingOf } from "@/lib/models";
import { costOf, formatUsd, hasPricing } from "@/lib/pricing";
import { localHeaders } from "@/lib/client-api";
import { useSynthStore } from "@/lib/store";
import { useI18n } from "@/lib/use-i18n";
import { formatBytes, formatTokens } from "@/lib/usage";
import { renameWorkspace } from "@/lib/workspaces";
import {
  type IngestedFile,
  type PipelineStep,
  type PipelineStepId,
  type PipelineStepStatus,
  type RejectedFile,
} from "@/lib/types";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/cn";

const PIPELINE_LABEL_KEYS: Record<PipelineStepId, MessageKey> = {
  scan: "pipeline.scan",
  plan: "pipeline.plan",
  select: "pipeline.select",
  synthesize: "pipeline.synthesize",
};

export function IngestPanel({ onSynthesized }: { onSynthesized: () => void }) {
  const files = useSynthStore((s) => s.files);
  const setFiles = useSynthStore((s) => s.setFiles);
  const selectedPaths = useSynthStore((s) => s.selectedPaths);
  const setSelectedPaths = useSynthStore((s) => s.setSelectedPaths);
  const context = useSynthStore((s) => s.context);
  const contextMeta = useSynthStore((s) => s.contextMeta);
  const busy = useSynthStore((s) => s.busy);
  const setFileDetailPath = useSynthStore((s) => s.setFileDetailPath);
  const autoContext = useSynthStore((s) => s.autoContext);
  const setAutoContext = useSynthStore((s) => s.setAutoContext);
  const pipeline = useSynthStore((s) => s.pipeline);
  const rootPath = useSynthStore((s) => s.rootPath);
  const setRootPath = useSynthStore((s) => s.setRootPath);
  const customModels = useSynthStore((s) => s.customModels);
  const activeModelId = useSynthStore((s) => s.activeModelId);
  const contextBaseline = useSynthStore((s) => s.contextBaseline);
  // Only the active conversation's baseline matters; select it by reference so
  // ordinary messages do not invalidate the memo below.
  const mergedBaseline = useSynthStore(
    (s) => s.conversations.find((c) => c.id === s.activeConversationId)?.mergedBaseline,
  );
  const mergeContextChanges = useSynthStore((s) => s.mergeContextChanges);
  const { t } = useI18n();

  const folderInput = useRef<HTMLInputElement>(null);
  const [rejected, setRejected] = useState<RejectedFile[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [scanning, setScanning] = useState(false);

  const selectedSet = new Set(selectedPaths);
  const selectedFiles = files.filter((file) => selectedSet.has(file.path));
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const selectedBytes = selectedFiles.reduce((sum, f) => sum + f.bytes, 0);
  const selectedTokens = selectedFiles.reduce(
    (sum, file) => sum + (file.tokens ?? estimateTokens(file.content)),
    0,
  );
  const rules = detectRulesFiles(files);
  const storageUsage = Math.min(1, totalBytes / MAX_TOTAL_BYTES);
  const window = contextWindowOf(customModels, activeModelId);
  const budget = contextBudgetOf(window);
  const pricing = pricingOf(customModels, activeModelId);
  const windowUsage = Math.min(1, selectedTokens / window);
  const estimatedCost = costOf(
    {
      promptTokens: selectedTokens,
      completionTokens: 0,
      totalTokens: selectedTokens,
      cachedTokens: 0,
      reasoningTokens: 0,
    },
    pricing,
  );
  const synthesizing = busy === "synth";
  const pipelineRunning = pipeline?.running ?? false;
  // Content-hash based: in-place edits count, mere selection toggles do not.
  const stale = useMemo(() => {
    if (!contextMeta) return false;
    const chosen = new Set(selectedPaths);
    const current = files.filter((file) => chosen.has(file.path));
    if (Object.keys(contextBaseline).length === 0) {
      const bytes = current.reduce((sum, file) => sum + file.bytes, 0);
      return contextMeta.fileCount !== current.length || contextMeta.totalBytes !== bytes;
    }
    return Object.entries(hashesOf(current)).some(
      ([path, hash]) => contextBaseline[path] !== hash,
    );
  }, [contextMeta, contextBaseline, files, selectedPaths]);
  const duplicateGroups = useMemo(() => findDuplicateGroups(files), [files]);
  const duplicatePaths = new Set(duplicateGroups.flatMap((group) => group.duplicates));
  const duplicateCount = duplicatePaths.size;

  const pendingChanges = useMemo(
    () => pendingContextChanges(mergedBaseline ?? contextBaseline, selectedPaths, files),
    [mergedBaseline, contextBaseline, selectedPaths, files],
  );

  const maybeAutoRun = () => {
    const after = useSynthStore.getState();
    if (
      after.autoContext &&
      !after.context &&
      after.files.length > 0 &&
      (after.apiKey || after.activeModelId !== "subq")
    ) {
      void autoSynthesize().then((ok) => {
        if (ok) onSynthesized();
      });
    }
  };

  const scanWorkspace = async (target?: string) => {
    setScanning(true);
    try {
      const headers = {
        "content-type": "application/json",
        ...(await localHeaders()),
      };
      const response = await fetch("/api/scan", {
        method: "POST",
        headers,
        body: JSON.stringify({ rootPath: target ?? rootPath }),
      });
      const data = (await response.json()) as {
        error?: string;
        path?: string;
        files?: IngestedFile[];
        rejected?: RejectedFile[];
        truncated?: boolean;
      };
      if (!response.ok) throw new Error(data.error ?? "Scan failed");
      const merged = appendFiles(useSynthStore.getState().files, data.files ?? []);
      setFiles(merged.files);
      setRejected([...(data.rejected ?? []), ...merged.rejected]);
      setNotice(
        `${t("ingest.scanned", { count: data.files?.length ?? 0, path: data.path ?? "" })}${
          data.truncated ? ` · ${t("ingest.scanTruncated")}` : ""
        }`,
      );
      if (typeof data.path === "string") setRootPath(data.path);
      maybeAutoRun();
    } catch (error) {
      useSynthStore
        .getState()
        .setError(error instanceof Error ? error.message : String(error));
    } finally {
      setScanning(false);
    }
  };

  const applyIncoming = (incoming: IngestedFile[], rejectedNow: RejectedFile[]) => {
    const before = useSynthStore.getState();
    const result = appendFiles(before.files, incoming);
    setFiles(result.files);
    setRejected([...rejectedNow, ...result.rejected]);
    const accepted = incoming.filter((file) =>
      result.files.some((kept) => kept.path === file.path),
    ).length;
    setNotice(
      accepted === 0 && result.rejected.length > 0 ? t("ingest.nothingAdded") : null,
    );
    // A fresh workspace takes the name of the first folder dropped into it.
    if (before.files.length === 0 && !before.context) {
      const root = inferWorkspaceName(result.files.map((f) => f.path));
      if (root) void renameWorkspace(before.activeWorkspaceId, root);
    }
    // "Pick a folder and let the AI do the rest": only for a workspace that
    // has no context yet, so imports never silently re-spend a big request.
    maybeAutoRun();
  };

  const onDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const transfer = event.dataTransfer;
    try {
      let collected = await collectFromDataTransfer(transfer.items);
      // Browsers without webkitGetAsEntry still expose plain files.
      if (collected.files.length === 0 && collected.rejected.length === 0) {
        collected = await collectFromFileList(transfer.files);
      }
      if (collected.files.length === 0 && collected.rejected.length === 0) {
        setNotice(t("ingest.emptyFolder"));
        return;
      }
      const { kept, ignored } = applyGitignore(collected.files, [
        ...useSynthStore.getState().files,
        ...collected.files,
      ]);
      applyIncoming(kept, collected.rejected);
      if (ignored > 0) setNotice(t("ingest.gitignored", { count: ignored }));
    } catch (error) {
      useSynthStore
        .getState()
        .setError(error instanceof Error ? error.message : String(error));
    }
  };

  const onPick = async (list: FileList | null) => {
    if (!list) return;
    if (list.length === 0) {
      // An empty folder is a valid thing to pick: keep the workspace usable.
      setNotice(t("ingest.emptyFolder"));
      return;
    }
    try {
      const collected = await collectFromFileList(list);
      if (collected.files.length === 0 && collected.rejected.length === 0) {
        setNotice(t("ingest.emptyFolder"));
        return;
      }
      const { kept, ignored } = applyGitignore(collected.files, [
        ...useSynthStore.getState().files,
        ...collected.files,
      ]);
      applyIncoming(kept, collected.rejected);
      if (ignored > 0) setNotice(t("ingest.gitignored", { count: ignored }));
    } catch (error) {
      useSynthStore
        .getState()
        .setError(error instanceof Error ? error.message : String(error));
    }
  };

  const runSynthesis = async () => {
    const ok = autoContext ? await autoSynthesize() : await synthesize();
    if (ok) onSynthesized();
  };

  const toggleSelection = (path: string) => {
    setSelectedPaths(
      selectedSet.has(path)
        ? selectedPaths.filter((p) => p !== path)
        : [...selectedPaths, path],
    );
  };

  const fitToWindow = () => {
    // Highest-value files first, then the smallest of equal value.
    const ranked = [...files].sort(
      (a, b) => scoreFile(b.path) - scoreFile(a.path) || a.bytes - b.bytes,
    );
    let total = 0;
    const chosen: string[] = [];
    for (const file of ranked) {
      const tokens = file.tokens ?? estimateTokens(file.content);
      if (total + tokens > budget) continue;
      chosen.push(file.path);
      total += tokens;
    }
    setSelectedPaths(chosen);
  };

  const needle = filter.trim().toLowerCase();
  const visibleFiles = needle
    ? files.filter((f) => f.path.toLowerCase().includes(needle))
    : files;

  return (
    <div className="space-y-3">
      <CollapsibleSection
        id="workspace"
        title={t("workspaceFiles.title")}
        icon={<Upload className="h-3.5 w-3.5" />}
        actions={
          files.length > 0 ? (
            <button
              onClick={() => {
                setFiles([]);
                setRejected([]);
                setFilter("");
              }}
              className="flex items-center gap-1 text-xs text-[var(--faint)] transition hover:text-[var(--danger)]"
            >
              <Trash2 className="h-3 w-3" />
              {t("ingest.clear")}
            </button>
          ) : undefined
        }
      >

        <div className="mb-4">
          <label
            className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--faint)]"
            htmlFor="tools-root"
          >
            {t("tools.root")}
          </label>
          <div className="flex flex-wrap gap-1.5">
            <input
              id="tools-root"
              value={rootPath}
              onChange={(event) => setRootPath(event.target.value)}
              placeholder={t("tools.rootPlaceholder")}
              spellCheck={false}
              className="min-w-0 flex-1 border border-[var(--line)] bg-[var(--panel-2)] px-2.5 py-2 font-mono text-xs text-[var(--ink)] outline-none transition placeholder:text-[var(--faint)] focus:border-[var(--accent)]/50"
            />
            <GlassButton size="sm" onClick={() => setPickerOpen(true)}>
              <FolderOpen className="h-3.5 w-3.5" />
              {t("tools.browse")}
            </GlassButton>
            <GlassButton
              size="sm"
              variant="primary"
              onClick={() => void scanWorkspace()}
              disabled={scanning}
            >
              {scanning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              {t("tools.scan")}
            </GlassButton>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--faint)]">
            {t("tools.rootHint")}
          </p>
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-label={t("ingest.chooseFolder")}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => folderInput.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              folderInput.current?.click();
            }
          }}
          className={cn(
            "group relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-7 text-center transition-all duration-200",
            dragging
              ? "scale-[0.99] border-[var(--accent)]/70 bg-[var(--accent)]/[0.07]"
              : "border-[var(--line-strong)] bg-[var(--panel-2)]/40 hover:border-[var(--accent)]/40 hover:bg-[var(--accent)]/[0.03]",
          )}
        >
          <Upload
            className={cn(
              "h-5 w-5 transition",
              dragging
                ? "text-[var(--accent)]"
                : "text-[var(--faint)] group-hover:text-[var(--accent)]",
            )}
          />
          <div className="text-sm text-[var(--ink)]">{t("ingest.drop")}</div>
          <div className="text-[12px] text-[var(--faint)]">{t("ingest.orChoose")}</div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--faint)]/80">
            {t("ingest.limits", {
              file: formatBytes(MAX_FILE_BYTES),
              total: formatBytes(MAX_TOTAL_BYTES),
            })}
          </div>
          <input
            ref={folderInput}
            type="file"
            multiple
            className="hidden"
            {...({ webkitdirectory: "" } as Record<string, string>)}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => {
              const input = event.currentTarget;
              const list = input.files;
              void onPick(list).finally(() => {
                input.value = "";
              });
            }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between text-xs text-[var(--faint)]">
          <span>
            {t("ingest.fileCount", { count: files.length, size: formatBytes(totalBytes) })}
          </span>
          <button
            onClick={() => folderInput.current?.click()}
            className="flex items-center gap-1 transition hover:text-[var(--accent)]"
          >
            <FolderOpen className="h-3 w-3" />
            {t("ingest.pickFolder")}
          </button>
        </div>

        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--line)]">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-500",
              storageUsage > 0.9
                ? "bg-gradient-to-r from-[var(--warn)] to-[var(--danger)]"
                : "bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)]",
            )}
            style={{ width: `${Math.max(storageUsage * 100, files.length ? 1.5 : 0)}%` }}
          />
        </div>
        <div className="mt-1 flex justify-between font-mono text-[11px] text-[var(--faint)]/80">
          <span>{formatBytes(totalBytes)}</span>
          <span>{t("ingest.cap", { size: formatBytes(MAX_TOTAL_BYTES) })}</span>
        </div>

        {notice ? (
          <p className="mt-2 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1.5 text-[12px] leading-relaxed text-[var(--faint)]">
            {notice}
          </p>
        ) : null}

        {rules.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-[var(--ok)]">
              <ShieldCheck className="h-3 w-3" />
              {t("ingest.rules")}
            </span>
            {rules.map((rule) => (
              <span
                key={rule}
                className="rounded-md border border-[var(--ok)]/25 bg-[var(--ok)]/10 px-1.5 py-0.5 font-mono text-[11px] text-[var(--ok)]"
              >
                {rule}
              </span>
            ))}
          </div>
        ) : null}

        {duplicateCount > 0 ? (
          <div className="mt-2 flex items-center justify-between gap-2 border border-[var(--warn)]/20 bg-[var(--warn)]/[0.05] px-2 py-1.5 text-[11px] text-[var(--warn)]">
            <span>{t("ingest.duplicates", { count: duplicateCount })}</span>
            <button
              onClick={() =>
                setFiles(files.filter((file) => !duplicatePaths.has(file.path)))
              }
              className="underline decoration-dotted underline-offset-2 transition hover:text-[var(--ink)]"
            >
              {t("ingest.removeDuplicates")}
            </button>
          </div>
        ) : null}

        {files.length > 0 ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--faint)]">
              <span className="mr-auto">
                {t("ingest.selected", {
                  selected: selectedFiles.length,
                  total: files.length,
                  size: formatBytes(selectedBytes),
                })}
              </span>
              <button
                onClick={() => setSelectedPaths(files.map((f) => f.path))}
                className="rounded-md border border-[var(--line)] px-1.5 py-0.5 transition hover:text-[var(--ink)]"
              >
                {t("ingest.selectAll")}
              </button>
              <button
                onClick={() => setSelectedPaths([])}
                className="rounded-md border border-[var(--line)] px-1.5 py-0.5 transition hover:text-[var(--ink)]"
              >
                {t("ingest.selectNone")}
              </button>
              <button
                onClick={fitToWindow}
                className="rounded-md border border-[var(--accent)]/30 bg-[var(--accent)]/[0.06] px-1.5 py-0.5 text-[var(--accent)] transition hover:bg-[var(--accent)]/10"
              >
                {t("ingest.fitWindow")}
              </button>
            </div>

            <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[var(--faint)]">
              <span>
                {formatTokens(selectedTokens)} tokens
                {hasPricing(pricing) ? ` · ≈ ${formatUsd(estimatedCost)}` : ""}
              </span>
              <span
                className={cn(
                  windowUsage > 0.98
                    ? "text-[var(--danger)]"
                    : windowUsage > 0.8
                      ? "text-[var(--warn)]"
                      : undefined,
                )}
              >
                {(windowUsage * 100).toFixed(1)}% · {formatTokens(window)}
              </span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--line)]">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-500",
                  windowUsage > 0.98
                    ? "bg-[var(--danger)]"
                    : windowUsage > 0.8
                      ? "bg-[var(--warn)]"
                      : "bg-[var(--accent)]",
                )}
                style={{ width: `${Math.max(windowUsage * 100, selectedFiles.length ? 1 : 0)}%` }}
              />
            </div>

            {files.length > 8 ? (
              <div className="relative mt-3">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--faint)]" />
                <input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder={t("ingest.searchFiles")}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-2)] py-1.5 pl-7 pr-2 text-xs text-[var(--ink)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]/50"
                />
              </div>
            ) : null}

            <FileList
              files={files}
              selected={selectedPaths}
              onToggle={toggleSelection}
              onSelectMany={(paths, select) => {
                const next = new Set(selectedPaths);
                for (const path of paths) {
                  if (select) next.add(path);
                  else next.delete(path);
                }
                setSelectedPaths([...next]);
              }}
              onOpen={setFileDetailPath}
              onRemove={(path) => setFiles(files.filter((f) => f.path !== path))}
              filter={filter}
            />
            {visibleFiles.length === 0 ? (
              <p className="mt-2 text-[12px] text-[var(--faint)]">{t("ingest.noMatch")}</p>
            ) : null}
          </>
        ) : null}

        {rejected.length > 0 ? (
          <div className="mt-3 max-h-28 overflow-y-auto rounded-lg border border-[var(--warn)]/20 bg-[var(--warn)]/[0.05] p-2">
            <div className="mb-1 flex items-center gap-1 text-[11px] uppercase tracking-wider text-[var(--warn)]">
              <AlertTriangle className="h-3 w-3" />
              {t("ingest.skipped", { count: rejected.length })}
            </div>
            {rejected.slice(0, 40).map((file, index) => (
              <div
                key={`${file.path}-${index}`}
                className="flex gap-2 py-0.5 font-mono text-[11px] text-[var(--faint)]"
              >
                <span className="min-w-0 flex-1 truncate" title={file.path}>
                  {file.path}
                </span>
                <span className="shrink-0 text-[var(--warn)]/70">{file.reason}</span>
              </div>
            ))}
          </div>
        ) : null}

        {files.length === 0 && context ? (
          <p className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] p-2 text-[12px] leading-relaxed text-[var(--faint)]">
            {t("ingest.restored")}
          </p>
        ) : null}

        {stale && context ? (
          <p className="mt-3 text-[12px] leading-relaxed text-[var(--warn)]/80">
            {t("ingest.stale")}
          </p>
        ) : null}

      </CollapsibleSection>

      <CollapsibleSection
        id="context"
        title={t("context.title")}
        icon={<Sparkles className="h-3.5 w-3.5" />}
      >
        {pendingChanges.length > 0 && context ? (
          <div className="mt-3 flex items-center justify-between gap-2 border border-[var(--accent)]/25 bg-[var(--accent)]/[0.06] px-2 py-1.5 text-[11px] text-[var(--accent)]">
            <span>{t("ingest.pendingChanges", { count: pendingChanges.length })}</span>
            <button
              onClick={() => mergeContextChanges()}
              className="shrink-0 underline decoration-dotted underline-offset-2 transition hover:text-[var(--ink)]"
            >
              {t("ingest.mergeChanges")}
            </button>
          </div>
        ) : null}

        <div className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-3 py-2">
          <div className="min-w-0">
            <div className="text-xs text-[var(--ink)]">{t("auto.title")}</div>
            <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--faint)]">
              {t("auto.hint")}
            </div>
          </div>
          <button
            role="switch"
            aria-checked={autoContext}
            aria-label={t("auto.title")}
            onClick={() => setAutoContext(!autoContext)}
            className={cn(
              "relative mt-0.5 h-5 w-9 shrink-0 border transition-colors duration-200",
              autoContext
                ? "border-[var(--accent)]/60 bg-[var(--accent)]/25"
                : "border-[var(--line)] bg-[var(--panel)]",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-3.5 w-3.5 transition-all duration-200",
                autoContext
                  ? "left-[18px] bg-[var(--accent)]"
                  : "left-0.5 bg-[var(--faint)]",
              )}
            />
          </button>
        </div>

        <GlassButton
          variant={synthesizing ? "danger" : "primary"}
          className="mt-2 w-full"
          disabled={
            synthesizing
              ? false
              : selectedFiles.length === 0 || Boolean(busy) || pipelineRunning
          }
          onClick={() =>
            synthesizing ? cancelActiveRequest() : void runSynthesis()
          }
        >
          {synthesizing ? (
            <Square className="h-3.5 w-3.5" />
          ) : pipelineRunning ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {synthesizing
            ? t("common.stop")
            : autoContext
              ? context
                ? t("auto.rerun")
                : t("auto.run")
              : context
                ? t("ingest.resynthesize")
                : t("ingest.synthesize")}
        </GlassButton>

        {pipeline ? <PipelineList steps={pipeline.steps} /> : null}
      </CollapsibleSection>

      {pickerOpen ? (
        <FolderPickerDialog
          open
          initialPath={rootPath}
          onClose={() => setPickerOpen(false)}
          onSelect={(path) => {
            setRootPath(path);
            setPickerOpen(false);
          }}
        />
      ) : null}

      <CollapsibleSection
        id="xray"
        title={t("xray.title")}
        icon={<Database className="h-3.5 w-3.5 text-[var(--accent-2)]" />}
      >
        {contextMeta ? (
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <Stat
              label={t("xray.files")}
              value={
                contextMeta.totalFileCount &&
                contextMeta.totalFileCount > contextMeta.fileCount
                  ? `${contextMeta.fileCount}/${contextMeta.totalFileCount}`
                  : String(contextMeta.fileCount)
              }
            />
            <Stat label={t("xray.bytes")} value={formatBytes(contextMeta.totalBytes)} />
            <Stat label={t("xray.tokens")} value={formatTokens(contextMeta.estimatedTokens)} />
            <Stat
              label={t("xray.window")}
              value={`${((contextMeta.estimatedTokens / window) * 100).toFixed(1)}%`}
            />
            <div className="col-span-2 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1.5">
              <div className="text-[11px] uppercase tracking-wider text-[var(--faint)]">
                {t("xray.prefix")}
              </div>
              <div className="truncate font-mono text-[12px] text-[var(--accent)]/85">
                {contextMeta.prefixHash}
              </div>
            </div>
            <div className="col-span-2 text-[12px] leading-relaxed text-[var(--faint)]">
              {t("xray.fingerprintHint")}
            </div>
          </dl>
        ) : (
          <p className="text-xs leading-relaxed text-[var(--faint)]">{t("xray.empty")}</p>
        )}
      </CollapsibleSection>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1.5">
      <dt className="text-[11px] uppercase tracking-wider text-[var(--faint)]">{label}</dt>
      <dd className="font-mono text-xs text-[var(--ink)]">{value}</dd>
    </div>
  );
}

function PipelineList({ steps }: { steps: PipelineStep[] }) {
  const { t } = useI18n();
  return (
    <ol className="mt-3 space-y-1.5 border border-[var(--line)] bg-[var(--panel-2)] p-2.5">
      {steps.map((step) => (
        <li key={step.id} className="flex items-center gap-2 text-[11px]">
          <StepIcon status={step.status} />
          <span
            className={
              step.status === "pending"
                ? "text-[var(--faint)]"
                : "text-[var(--ink)]"
            }
          >
            {t(PIPELINE_LABEL_KEYS[step.id])}
          </span>
          {step.detail ? (
            <span
              className="ml-auto max-w-[58%] truncate text-right font-mono text-[11px] text-[var(--faint)]"
              title={step.detail}
            >
              {step.detail}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function StepIcon({ status }: { status: PipelineStepStatus }) {
  if (status === "running") {
    return <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--accent)]" />;
  }
  if (status === "done") return <Check className="h-3 w-3 shrink-0 text-[var(--ok)]" />;
  if (status === "skipped") return <Minus className="h-3 w-3 shrink-0 text-[var(--faint)]" />;
  if (status === "error") {
    return <AlertTriangle className="h-3 w-3 shrink-0 text-[var(--danger)]" />;
  }
  return <Circle className="h-3 w-3 shrink-0 text-[var(--faint)]/40" />;
}

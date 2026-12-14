"use client";

import { useRef, useState } from "react";
import { Check, Download, FolderKanban, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { GlassButton } from "./Glass";
import {
  createWorkspace,
  deleteWorkspace,
  flushActiveWorkspace,
  importWorkspace,
  renameWorkspace,
  snapshotActiveWorkspace,
  switchWorkspace,
} from "@/lib/workspaces";
import { exportWorkspace, parseWorkspaceBundle } from "@/lib/workspace-io";
import { useSynthStore } from "@/lib/store";
import { useI18n } from "@/lib/use-i18n";
import { cn } from "@/lib/cn";

export function WorkspaceRail() {
  const workspaces = useSynthStore((s) => s.workspaces);
  const activeId = useSynthStore((s) => s.activeWorkspaceId);
  const loading = useSynthStore((s) => s.loadingWorkspace);
  const { t } = useI18n();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const exportActive = async () => {
    await flushActiveWorkspace();
    const data = snapshotActiveWorkspace();
    if (!data) return;
    const blob = new Blob([exportWorkspace(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${data.name.replace(/[^\w.-]+/g, "-") || "workspace"}.subq.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importFromFile = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseWorkspaceBundle(await file.text());
    if (!parsed.ok) {
      useSynthStore.getState().setError(parsed.error);
      return;
    }
    await importWorkspace(parsed.workspace);
  };

  const commitRename = (id: string) => {
    void renameWorkspace(id, draft);
    setEditingId(null);
  };

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--line)] bg-[var(--panel)]/60 lg:w-[232px]">
      <div className="flex items-center justify-between px-3 pb-2 pt-3">
        <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--faint)]">
          {t("workspace.title")}
        </span>
        <GlassButton
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          onClick={() => void createWorkspace()}
          title={t("workspace.new")}
          aria-label={t("workspace.new")}
        >
          <Plus className="h-3.5 w-3.5" />
        </GlassButton>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-2">
        {workspaces.length === 0 ? (
          <p className="px-2 py-4 text-[12px] text-[var(--faint)]">{t("workspace.empty")}</p>
        ) : null}

        {workspaces.map((workspace) => {
          const active = workspace.id === activeId;
          const editing = editingId === workspace.id;
          const deleting = pendingDelete === workspace.id;

          return (
            <div
              key={workspace.id}
              className={cn(
                "group relative rounded-xl border px-2 py-2 transition",
                active
                  ? "border-[var(--accent)]/35 bg-[var(--accent)]/[0.07]"
                  : "border-transparent hover:border-[var(--line)] hover:bg-[var(--panel-2)]",
              )}
            >
              {editing ? (
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") commitRename(workspace.id);
                      if (event.key === "Escape") setEditingId(null);
                    }}
                    className="min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-1 text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
                    aria-label={t("workspace.nameLabel")}
                  />
                  <button
                    onClick={() => commitRename(workspace.id)}
                    className="rounded p-1 text-[var(--accent)] hover:bg-[var(--accent)]/10"
                    aria-label={t("common.save")}
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    className="rounded p-1 text-[var(--faint)] hover:text-[var(--ink)]"
                    aria-label={t("common.cancel")}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    if (!active) void switchWorkspace(workspace.id);
                  }}
                  className="block w-full min-w-0 text-left"
                  title={workspace.name}
                >
                  <div className="flex items-center gap-1.5">
                    <FolderKanban
                      className={cn(
                        "h-3 w-3 shrink-0",
                        active ? "text-[var(--accent)]" : "text-[var(--faint)]",
                      )}
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-[12px]",
                        active ? "text-[var(--ink)]" : "text-[var(--muted)]",
                      )}
                    >
                      {workspace.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 pl-[18px] font-mono text-[11px] text-[var(--faint)]">
                    <span>{t("workspace.files", { count: workspace.fileCount })}</span>
                    <span>·</span>
                    <span>{t("workspace.turns", { count: workspace.messageCount })}</span>
                    {workspace.hasContext ? (
                      <span className="text-[var(--accent)]">· ctx</span>
                    ) : null}
                  </div>
                </button>
              )}

              {!editing && !deleting ? (
                <div className="absolute right-1 top-1 hidden items-center gap-0.5 rounded-lg bg-[var(--panel)]/90 p-0.5 group-hover:flex">
                  <button
                    onClick={() => {
                      setEditingId(workspace.id);
                      setDraft(workspace.name);
                    }}
                    className="rounded p-1 text-[var(--faint)] hover:text-[var(--ink)]"
                    aria-label={t("workspace.rename")}
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                  <button
                    onClick={() => setPendingDelete(workspace.id)}
                    className="rounded p-1 text-[var(--faint)] hover:text-[var(--danger)]"
                    aria-label={t("workspace.delete")}
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              ) : null}

              {deleting ? (
                <div className="mt-1.5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/[0.07] p-1.5">
                  <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                    {t("workspace.deleteBody", { name: workspace.name })}
                  </p>
                  <div className="mt-1 flex justify-end gap-1">
                    <button
                      onClick={() => setPendingDelete(null)}
                      className="rounded px-1.5 py-0.5 text-[11px] text-[var(--faint)] hover:text-[var(--ink)]"
                    >
                      {t("common.cancel")}
                    </button>
                    <button
                      onClick={() => {
                        void deleteWorkspace(workspace.id);
                        setPendingDelete(null);
                      }}
                      className="rounded bg-[var(--danger)]/15 px-1.5 py-0.5 text-[11px] text-[var(--danger)] hover:bg-[var(--danger)]/25"
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="space-y-1.5 border-t border-[var(--line)] p-2">
        <GlassButton
          size="sm"
          variant="ghost"
          className="w-full justify-center"
          onClick={() => void createWorkspace()}
          disabled={loading}
        >
          <Plus className="h-3.5 w-3.5" />
          {t("workspace.new")}
        </GlassButton>
        <div className="flex gap-1.5">
          <GlassButton
            size="sm"
            variant="ghost"
            className="flex-1 justify-center"
            onClick={() => void exportActive()}
            disabled={!activeId}
          >
            <Download className="h-3.5 w-3.5" />
            {t("workspace.export")}
          </GlassButton>
          <GlassButton
            size="sm"
            variant="ghost"
            className="flex-1 justify-center"
            onClick={() => importInput.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {t("workspace.import")}
          </GlassButton>
          <input
            ref={importInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void importFromFile(file);
            }}
          />
        </div>
      </div>
    </aside>
  );
}

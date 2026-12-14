"use client";

import { useEffect, useRef, useState } from "react";
import { Command } from "lucide-react";
import { autoSynthesize } from "@/lib/actions";
import { themeLabelKey } from "@/lib/i18n";
import { applyLanguage, applyTheme } from "@/lib/preferences";
import { useSynthStore } from "@/lib/store";
import { THEME_IDS } from "@/lib/types";
import { useEscape } from "@/lib/use-escape";
import { useI18n } from "@/lib/use-i18n";
import { createWorkspace, switchWorkspace } from "@/lib/workspaces";
import { cn } from "@/lib/cn";

type PaletteCommand = {
  id: string;
  label: string;
  run: () => void;
};

export function CommandPalette({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void;
  onOpenSettings: (tab: "subq" | "models") => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const workspaces = useSynthStore((s) => s.workspaces);
  const conversations = useSynthStore((s) => s.conversations);
  const customModels = useSynthStore((s) => s.customModels);
  const files = useSynthStore((s) => s.files);
  const setActiveModelId = useSynthStore((s) => s.setActiveModelId);
  const toggleSidebar = useSynthStore((s) => s.toggleSidebar);
  const toggleIngest = useSynthStore((s) => s.toggleIngest);
  const newConversation = useSynthStore((s) => s.newConversation);
  const switchConversation = useSynthStore((s) => s.switchConversation);
  const setTheme = useSynthStore((s) => s.setTheme);
  const setLanguage = useSynthStore((s) => s.setLanguage);
  const setFileDetailPath = useSynthStore((s) => s.setFileDetailPath);

  useEscape(true, onClose);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);

  const commands: PaletteCommand[] = [
    {
      id: "new-chat",
      label: t("cmd.newChat"),
      run: () => newConversation(t("chat.newConversation")),
    },
    { id: "new-workspace", label: t("cmd.newWorkspace"), run: () => void createWorkspace() },
    { id: "auto-synth", label: t("cmd.autoSynth"), run: () => void autoSynthesize() },
    { id: "toggle-rail", label: t("cmd.toggleRail"), run: toggleSidebar },
    { id: "toggle-ingest", label: t("cmd.toggleIngest"), run: toggleIngest },
    { id: "settings", label: t("cmd.settings"), run: () => onOpenSettings("subq") },
    { id: "models", label: t("cmd.models"), run: () => onOpenSettings("models") },
    {
      id: "language",
      label: t("cmd.language"),
      run: () => {
        const next = (useSynthStore.getState().language ?? "en") === "en" ? "zh" : "en";
        setLanguage(next);
        applyLanguage(next);
      },
    },
    ...THEME_IDS.map((theme) => ({
      id: `theme-${theme}`,
      label: `${t("cmd.theme")}: ${t(themeLabelKey(theme))}`,
      run: () => {
        setTheme(theme);
        applyTheme(theme);
      },
    })),
    ...workspaces.map((workspace) => ({
      id: `workspace-${workspace.id}`,
      label: `${t("cmd.workspace")}: ${workspace.name}`,
      run: () => void switchWorkspace(workspace.id),
    })),
    ...conversations.map((conversation) => ({
      id: `conversation-${conversation.id}`,
      label: `${t("cmd.conversation")}: ${
        conversation.messages.length > 0
          ? conversation.name
          : t("chat.newConversation")
      }`,
      run: () => switchConversation(conversation.id),
    })),
    ...[
      { id: "subq", label: "SubQ Savant 1.4" },
      ...customModels.map((model) => ({ id: model.id, label: model.name })),
    ].map((model) => ({
      id: `model-${model.id}`,
      label: `${t("cmd.model")}: ${model.label}`,
      run: () => setActiveModelId(model.id),
    })),
    ...files.slice(0, 300).map((file) => ({
      id: `file-${file.path}`,
      label: `${t("cmd.openFile")}: ${file.path}`,
      run: () => setFileDetailPath(file.path),
    })),
  ];

  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? commands.filter((command) => command.label.toLowerCase().includes(needle))
    : commands;
  const shown = filtered.slice(0, 60);

  const runAt = (position: number) => {
    const command = shown[position];
    if (!command) return;
    command.run();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("cmd.placeholder")}
        className="view-in w-full max-w-xl border border-[var(--line)] bg-[var(--panel)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2.5">
          <Command className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setIndex((current) => Math.min(shown.length - 1, current + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((current) => Math.max(0, current - 1));
              } else if (event.key === "Enter") {
                event.preventDefault();
                runAt(index);
              }
            }}
            placeholder={t("cmd.placeholder")}
            className="flex-1 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--faint)]"
          />
          <kbd className="border border-[var(--line)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--faint)]">
            esc
          </kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-1">
          {shown.length === 0 ? (
            <p className="px-2 py-3 text-xs text-[var(--faint)]">{t("cmd.empty")}</p>
          ) : (
            shown.map((command, position) => (
              <button
                key={command.id}
                onClick={() => runAt(position)}
                onMouseEnter={() => setIndex(position)}
                className={cn(
                  "flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs transition",
                  position === index
                    ? "bg-[var(--accent)]/10 text-[var(--ink)]"
                    : "text-[var(--muted)] hover:bg-[var(--panel-2)]",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{command.label}</span>
                {position === index ? (
                  <span className="shrink-0 font-mono text-[11px] text-[var(--faint)]">↵</span>
                ) : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

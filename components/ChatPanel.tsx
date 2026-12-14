"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Eye,
  Archive,
  GitBranch,
  Loader2,
  ListChecks,
  Lock,
  MessageSquare,
  MessagesSquare,
  Plus,
  RefreshCw,
  ShieldAlert,
  Square,
  Sparkles,
  Terminal,
  Trash2,
  Unlock,
  User,
  Wrench,
} from "lucide-react";
import { GlassButton } from "./Glass";
import { MarkdownView } from "./MarkdownView";
import {
  ask,
  cancelActiveRequest,
  refreshPendingApprovals,
  regenerateLast,
  resolveApproval,
} from "@/lib/actions";
import { localHeaders } from "@/lib/client-api";
import { detectLanguage, extractSuggestedQuestions } from "@/lib/report";
import { SKILLS } from "@/lib/skills";
import { disabledToolNames } from "@/lib/plugins";
import { useSynthStore } from "@/lib/store";
import { useI18n } from "@/lib/use-i18n";
import {
  EFFORTS,
  type ChatMessage,
  type Mode,
  type PermissionMode,
} from "@/lib/types";
import { formatTokens } from "@/lib/usage";
import { cn } from "@/lib/cn";
import { useEscape } from "@/lib/use-escape";

const SUGGESTION_KEYS = [
  "chat.suggestion1",
  "chat.suggestion2",
  "chat.suggestion3",
] as const;

const PERMISSIONS: {
  value: PermissionMode;
  label: "permission.readonly" | "permission.workspace" | "permission.full";
  hint:
    | "permission.readonly.hint"
    | "permission.workspace.hint"
    | "permission.full.hint";
  icon: typeof Eye;
}[] = [
  { value: "readonly", label: "permission.readonly", hint: "permission.readonly.hint", icon: Eye },
  { value: "workspace", label: "permission.workspace", hint: "permission.workspace.hint", icon: Lock },
  { value: "full", label: "permission.full", hint: "permission.full.hint", icon: Unlock },
];

export function ChatPanel({ onManageModels }: { onManageModels: () => void }) {
  const messages = useSynthStore((s) => s.messages);
  const mode = useSynthStore((s) => s.mode);
  const setMode = useSynthStore((s) => s.setMode);
  const effort = useSynthStore((s) => s.effort);
  const setEffort = useSynthStore((s) => s.setEffort);
  const context = useSynthStore((s) => s.context);
  const report = useSynthStore((s) => s.report);
  const todos = useSynthStore((s) => s.todos);
  const plugins = useSynthStore((s) => s.plugins);
  const busy = useSynthStore((s) => s.busy);
  const customModels = useSynthStore((s) => s.customModels);
  const activeModelId = useSynthStore((s) => s.activeModelId);
  const setActiveModelId = useSynthStore((s) => s.setActiveModelId);
  const conversations = useSynthStore((s) => s.conversations);
  const activeConversationId = useSynthStore((s) => s.activeConversationId);
  const switchConversation = useSynthStore((s) => s.switchConversation);
  const newConversation = useSynthStore((s) => s.newConversation);
  const deleteConversation = useSynthStore((s) => s.deleteConversation);
  const permission = useSynthStore((s) => s.permission);
  const setPermission = useSynthStore((s) => s.setPermission);
  const { t, locale } = useI18n();

  const [draft, setDraft] = useState("");
  const [modelMenu, setModelMenu] = useState(false);
  const [convMenu, setConvMenu] = useState(false);
  const [skillMenu, setSkillMenu] = useState(false);
  const activeSkillId = useSynthStore((s) => s.activeSkillId);
  const setActiveSkillId = useSynthStore((s) => s.setActiveSkillId);
  const activeSkill = SKILLS.find((skill) => skill.id === activeSkillId) ?? SKILLS[0];
  useEscape(modelMenu, () => setModelMenu(false));
  useEscape(convMenu, () => setConvMenu(false));
  useEscape(skillMenu, () => setSkillMenu(false));
  const bottom = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const chatting = busy === "chat";
  const busyAny = busy !== null;
  const pendingApprovals = useSynthStore((s) => s.pendingApprovals);
  const pendingMessage = [...messages]
    .reverse()
    .find((message) => message.pendingApproval);
  const awaitingApproval =
    pendingApprovals.length > 0 || Boolean(pendingMessage);

  const activeCustom = customModels.find((m) => m.id === activeModelId);
  const effectiveId = activeModelId !== "subq" && !activeCustom ? "subq" : activeModelId;
  const activeLabel =
    effectiveId === "subq" ? "SubQ Savant 1.4" : activeCustom?.name ?? "Model";
  const supportsEffort = effectiveId === "subq" || Boolean(activeCustom?.sendReasoningEffort);
  const supportsTools = effectiveId === "subq" || activeCustom?.supportsTools !== false;

  // Prefer the questions the model wrote for this repo over the generic ones.
  const reportQuestions = extractSuggestedQuestions(report);
  const reportLanguage = detectLanguage(report);
  // Only use the report's own questions when they are in the current language.
  const useReportQuestions =
    reportQuestions.length > 0 &&
    (reportLanguage === "unknown" || reportLanguage === locale);
  const suggestions = useReportQuestions
    ? reportQuestions
    : SUGGESTION_KEYS.map((key) => t(key));
  const activeConversation = conversations.find((c) => c.id === activeConversationId);
  const isArchived = activeConversation?.archived === true;
  const activeName =
    activeConversation && activeConversation.messages.length > 0
      ? activeConversation.name
      : t("chat.newConversation");

  useEffect(() => {
    // Follow the stream only while the user is at the bottom.
    if (nearBottom.current) {
      bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
    }
  }, [messages, chatting, activeConversationId]);

  // The server owns pending approvals: poll so a lost UI event (or a reload)
  // cannot leave the user stuck without buttons.
  useEffect(() => {
    void refreshPendingApprovals();
    const timer = setInterval(() => void refreshPendingApprovals(), 5000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return () => clearInterval(timer);
  }, [activeConversationId]);

  const send = () => {
    const question = draft.trim();
    if (!question || chatting || isArchived) return;
    setDraft("");
    void ask(question);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-2">
        <ModeToggle mode={mode} onChange={setMode} />

        <div className="flex items-center gap-1">
          <div className="relative">
            <button
              onClick={() => setConvMenu((open) => !open)}
              className="flex items-center gap-1.5 border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1 text-[11px] text-[var(--muted)] transition hover:text-[var(--ink)]"
              aria-expanded={convMenu}
              aria-label={t("chat.conversations")}
            >
              <MessagesSquare className="h-3 w-3 text-[var(--accent-2)]" />
              <span className="max-w-[140px] truncate">{activeName}</span>
              <ChevronDown className="h-3 w-3" />
            </button>
            {convMenu ? (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setConvMenu(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 top-8 z-20 max-h-80 w-80 overflow-y-auto border border-[var(--line)] bg-[var(--panel)] p-1 shadow-2xl">
                  {[...conversations]
                    .sort(
                      (a, b) => Number(a.archived ?? false) - Number(b.archived ?? false),
                    )
                    .map((conversation) => {
                    const display =
                      conversation.messages.length > 0
                        ? conversation.name
                        : t("chat.newConversation");
                    return (
                      <div
                        key={conversation.id}
                        className={cn(
                          "group flex items-center gap-1 px-2 py-1.5 transition",
                          conversation.id === activeConversationId
                            ? "bg-[var(--accent)]/10"
                            : "hover:bg-[var(--panel-2)]",
                        )}
                      >
                        <button
                          onClick={() => {
                            switchConversation(conversation.id);
                            setConvMenu(false);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--ink)]">
                            {display}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-[var(--faint)]">
                            {conversation.messages.length}
                          </span>
                        </button>
                        {conversations.length > 1 ? (
                          <button
                            onClick={() => deleteConversation(conversation.id)}
                            className="shrink-0 p-0.5 text-[var(--faint)] opacity-0 transition hover:text-[var(--danger)] group-hover:opacity-100"
                            aria-label={t("chat.deleteConversation")}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                  <div className="my-1 h-px bg-[var(--line)]" />
                  <button
                    onClick={() => {
                      newConversation(t("chat.newConversation"));
                      setConvMenu(false);
                    }}
                    className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-[11px] text-[var(--accent)] transition hover:bg-[var(--panel-2)]"
                  >
                    <Plus className="h-3 w-3" />
                    {t("chat.newConversation")}
                  </button>
                </div>
              </>
            ) : null}
          </div>
          <GlassButton
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={() => newConversation(t("chat.newConversation"))}
            aria-label={t("chat.newConversation")}
            title={t("chat.newConversation")}
          >
            <Plus className="h-3.5 w-3.5" />
          </GlassButton>
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto px-3 py-4"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        onScroll={(event) => {
          const el = event.currentTarget;
          nearBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
            <Sparkles className="h-6 w-6 text-[var(--accent-2)]/70" />
            <p className="max-w-sm text-[13px] leading-relaxed text-[var(--muted)]">
              {context ? t("chat.ready") : t("chat.readyPlain")}
            </p>
            <div className="flex max-w-md flex-wrap justify-center gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => setDraft(suggestion)}
                  className="border border-[var(--line)] bg-[var(--panel-2)] px-3 py-1.5 text-xs text-[var(--muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--accent)]"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-3">
            {messages.map((message, index) => (
              <MessageBubble
                key={message.id}
                message={message}
                index={index}
                isLast={index === messages.length - 1}
                canBranch={!isArchived}
                canRegenerate={!chatting}
                branchName={`${activeName} · ${t("chat.branch")}`}
              />
            ))}
            {chatting && !messages.at(-1)?.pending ? (
              <div role="status" className="flex items-center gap-2 px-1 text-xs text-[var(--faint)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                {t("chat.thinking")}
              </div>
            ) : null}
            <div ref={bottom} />
          </div>
        )}
      </div>

      <div className="border-t border-[var(--line)] p-3">
        {todos.length > 0 ? (
          <div className="mb-2 max-h-28 overflow-y-auto border border-[var(--line)] bg-[var(--panel-2)] p-2">
            <div className="mb-1 font-mono text-[11px] uppercase tracking-wider text-[var(--faint)]">
              {t("chat.tasks")}
            </div>
            <ul className="space-y-0.5">
              {todos.map((todo, index) => (
                <li key={index} className="flex items-start gap-1.5 text-[12px]">
                  <span
                    className={
                      todo.status === "done"
                        ? "text-[var(--ok)]"
                        : todo.status === "in_progress"
                          ? "text-[var(--warn)]"
                          : "text-[var(--faint)]"
                    }
                  >
                    {todo.status === "done" ? "✓" : todo.status === "in_progress" ? "◐" : "○"}
                  </span>
                  <span
                    className={
                      todo.status === "done"
                        ? "text-[var(--faint)] line-through"
                        : "text-[var(--muted)]"
                    }
                  >
                    {todo.text}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {pendingApprovals.length > 0 ? (
          <div className="mb-2 space-y-2">
            {pendingApprovals.map((approval) => (
              <div
                key={approval.id}
                className="border border-[var(--warn)]/35 bg-[var(--warn)]/[0.06] p-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--warn)]" />
                  <span className="min-w-0 flex-1 text-[12px] text-[var(--warn)]">
                    {t("chat.approvalNeeded", {
                      count: approval.writes.length + approval.commands.length,
                    })}
                  </span>
                  <button
                    onClick={() => void resolveApproval(approval.id, false)}
                    disabled={busyAny}
                    className="border border-[var(--line)] px-2.5 py-1 text-[11px] text-[var(--muted)] transition hover:text-[var(--ink)] disabled:opacity-40"
                  >
                    {t("chat.reject")}
                  </button>
                  <button
                    onClick={() => void resolveApproval(approval.id, true)}
                    disabled={busyAny}
                    className="border border-[var(--ok)]/40 bg-[var(--ok)]/10 px-2.5 py-1 text-[11px] text-[var(--ok)] transition hover:bg-[var(--ok)]/20 disabled:opacity-40"
                  >
                    {t("chat.approve")}
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[11px] text-[var(--faint)]">
                  {approval.writes.map((write) => (
                    <span
                      key={write.callId}
                      className="max-w-full truncate border border-[var(--line)] px-1.5 py-0.5"
                    >
                      {write.name} · {write.path}
                    </span>
                  ))}
                  {approval.commands.map((command) => (
                    <span
                      key={command.callId}
                      className="max-w-full truncate border border-[var(--line)] px-1.5 py-0.5"
                    >
                      $ {command.program} {command.args.join(" ")}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {isArchived ? (
          <div className="mb-2 flex items-center gap-2 border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1.5 text-[11px] text-[var(--muted)]">
            <Archive className="h-3 w-3 shrink-0" />
            <span className="min-w-0 flex-1 leading-relaxed">{t("chat.archivedNotice")}</span>
            <button
              onClick={() => newConversation(t("chat.newConversation"))}
              className="shrink-0 text-[var(--accent)] underline decoration-dotted underline-offset-2"
            >
              {t("chat.startNew")}
            </button>
          </div>
        ) : null}
        <div className="flex items-end gap-2 border border-[var(--line)] bg-[var(--panel-2)] p-2 transition focus-within:border-[var(--accent)]/40">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              // Never send while an IME is composing (Chinese/Japanese input).
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            rows={2}
            placeholder={
              awaitingApproval
                ? t("chat.awaitingApproval")
                : context
                  ? mode === "audit"
                    ? t("chat.placeholderAudit")
                    : t("chat.placeholderAsk")
                  : t("chat.placeholderPlain")
            }
            disabled={busyAny || isArchived || awaitingApproval}
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1 py-1 text-sm text-[var(--ink)] outline-none placeholder:text-[var(--faint)] disabled:opacity-50"
          />
          <GlassButton
            variant={chatting ? "danger" : "primary"}
            size="icon"
            onClick={chatting ? cancelActiveRequest : send}
            disabled={
              chatting ? false : isArchived || awaitingApproval || !draft.trim()
            }
            aria-label={chatting ? t("common.stop") : t("chat.send")}
            title={chatting ? t("common.stop") : t("chat.send")}
          >
            {chatting ? <Square className="h-3.5 w-3.5" /> : <ArrowUp className="h-4 w-4" />}
          </GlassButton>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-1.5">
          {plugins.skills ? (
          <div className="relative">
            <button
              onClick={() => setSkillMenu((open) => !open)}
              className="flex items-center gap-1 border border-[var(--line)] px-1.5 py-0.5 text-[11px] text-[var(--faint)] transition hover:text-[var(--ink)]"
              aria-expanded={skillMenu}
              aria-label={t("chat.skill")}
            >
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              <span className="max-w-[110px] truncate">{t(activeSkill.labelKey)}</span>
              <ChevronDown className="h-3 w-3" />
            </button>
            {skillMenu ? (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setSkillMenu(false)}
                  aria-hidden="true"
                />
                <div className="absolute bottom-7 left-0 z-20 w-64 border border-[var(--line)] bg-[var(--panel)] p-1 shadow-2xl">
                  {SKILLS.map((skill) => (
                    <button
                      key={skill.id}
                      onClick={() => {
                        setActiveSkillId(skill.id);
                        setSkillMenu(false);
                      }}
                      className={cn(
                        "flex w-full flex-col px-2 py-1.5 text-left transition",
                        skill.id === activeSkillId
                          ? "bg-[var(--accent)]/10 text-[var(--ink)]"
                          : "text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2 text-[12px]">
                        {t(skill.labelKey)}
                        {skill.id === activeSkillId ? (
                          <Check className="h-3 w-3 text-[var(--accent)]" />
                        ) : null}
                      </span>
                      <span className="mt-0.5 text-[11px] leading-relaxed text-[var(--faint)]">
                        {t(skill.hintKey)}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>
          ) : null}
          <div
            className={cn("flex items-center gap-0.5", !supportsTools && "opacity-40")}
            title={
              supportsTools
                ? t("permission.label")
                : t("permission.toolsOff")
            }
          >
            {PERMISSIONS.map(({ value, label, hint, icon: Icon }) => (
              <button
                key={value}
                onClick={() => {
                  if (
                    value === "full" &&
                    !window.confirm(t("permission.fullConfirm"))
                  ) {
                    return;
                  }
                  setPermission(value);
                }}
                disabled={!supportsTools}
                title={t(hint)}
                className={cn(
                  "flex items-center gap-1 border px-1.5 py-0.5 text-[11px] transition",
                  permission === value
                    ? value === "full"
                      ? "border-[var(--danger)]/50 bg-[var(--danger)]/10 text-[var(--danger)]"
                      : "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
                    : "border-[var(--line)] text-[var(--faint)] hover:text-[var(--ink)]",
                )}
              >
                <Icon className="h-3 w-3" />
                <span className="hidden sm:inline">{t(label)}</span>
              </button>
            ))}
          </div>
          </div>

          <div className="flex items-center gap-2">
            {supportsEffort ? (
              <div className="flex items-center gap-1">
                {EFFORTS.map((value) => (
                  <button
                    key={value}
                    onClick={() => setEffort(value)}
                    className={cn(
                      "border px-1.5 py-0.5 font-mono text-[11px] uppercase transition",
                      effort === value
                        ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
                        : "border-[var(--line)] text-[var(--faint)] hover:text-[var(--ink)]",
                    )}
                  >
                    {value}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-[11px] text-[var(--faint)]">
                {t("chat.effortUnsupported")}
              </span>
            )}

            <span className="h-3 w-px bg-[var(--line)]" />

            <div className="relative">
              <button
                onClick={() => setModelMenu((open) => !open)}
                className="flex items-center gap-1.5 border border-[var(--line)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--muted)] transition hover:text-[var(--ink)]"
                aria-expanded={modelMenu}
                aria-label={t("chat.model")}
              >
                <Cpu className="h-3 w-3 text-[var(--accent)]" />
                <span className="max-w-[140px] truncate">{activeLabel}</span>
                <ChevronDown className="h-3 w-3" />
              </button>

              {modelMenu ? (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setModelMenu(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute bottom-9 right-0 z-20 w-72 border border-[var(--line)] bg-[var(--panel)] p-1 shadow-2xl">
                    <ModelItem
                      label="SubQ Savant 1.4"
                      detail="subq-savant-1.4"
                      active={effectiveId === "subq"}
                      onClick={() => {
                        setActiveModelId("subq");
                        setModelMenu(false);
                      }}
                    />
                    {customModels.map((model) => (
                      <ModelItem
                        key={model.id}
                        label={model.name}
                        detail={`${model.model} · ${model.baseUrl}`}
                        active={effectiveId === model.id}
                        onClick={() => {
                          setActiveModelId(model.id);
                          setModelMenu(false);
                        }}
                      />
                    ))}
                    <div className="my-1 h-px bg-[var(--line)]" />
                    <button
                      onClick={() => {
                        setModelMenu(false);
                        onManageModels();
                      }}
                      className="w-full px-2 py-1.5 text-left text-[11px] text-[var(--faint)] transition hover:bg-[var(--panel-2)] hover:text-[var(--ink)]"
                    >
                      {t("models.manage")}
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <p className="mt-1 text-[11px] text-[var(--faint)]">{t("chat.hint")}</p>
      </div>
    </div>
  );
}

function ModelItem({
  label,
  detail,
  active,
  onClick,
}: {
  label: string;
  detail: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-2 py-1.5 text-left transition",
        active
          ? "bg-[var(--accent)]/10 text-[var(--ink)]"
          : "text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[11px]">{label}</span>
        <span className="truncate font-mono text-[11px] text-[var(--faint)]">{detail}</span>
      </span>
      {active ? <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" /> : null}
    </button>
  );
}

function ModeToggle({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const { t } = useI18n();
  const plugins = useSynthStore((s) => s.plugins);
  const options: {
    value: Mode;
    key: "chat.mode.ask" | "chat.mode.audit" | "chat.mode.plan";
    icon: typeof MessageSquare;
  }[] = [
    { value: "ask", key: "chat.mode.ask", icon: MessageSquare },
    { value: "audit", key: "chat.mode.audit", icon: ShieldAlert },
    { value: "plan", key: "chat.mode.plan", icon: ListChecks },
  ];
  const visible = options.filter(
    (option) => option.value !== "plan" || plugins.planMode,
  );
  return (
    <div className="flex border border-[var(--line)] bg-[var(--panel-2)] p-0.5">
      {visible.map(({ value, key, icon: Icon }) => (
        <button
          key={value}
          onClick={() => onChange(value)}
          className={cn(
            "flex items-center gap-1.5 px-2.5 py-1 text-xs transition",
            mode === value
              ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm"
              : "text-[var(--faint)] hover:text-[var(--ink)]",
          )}
        >
          <Icon className="h-3 w-3" />
          {t(key)}
        </button>
      ))}
    </div>
  );
}

const MessageBubble = memo(function MessageBubble({
  message,
  index,
  isLast,
  canBranch,
  canRegenerate,
  branchName,
}: {
  message: ChatMessage;
  index: number;
  isLast: boolean;
  canBranch: boolean;
  canRegenerate: boolean;
  branchName: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [undone, setUndone] = useState<Record<string, "pending" | "done" | "error">>({});
  const rootPath = useSynthStore((s) => s.rootPath);
  const busy = useSynthStore((s) => s.busy !== null);
  const [writeChoices, setWriteChoices] = useState<Record<string, boolean>>({});
  const [hunkChoices, setHunkChoices] = useState<Record<string, Record<number, boolean>>>({});
  const choiceFor = (callId: string) => writeChoices[callId] ?? true;
  const hunkChosen = (callId: string, index: number) =>
    hunkChoices[callId]?.[index] ?? true;
  const selectedHunks = (write: { callId: string; hunks: { index: number }[] }) =>
    write.hunks.filter((hunk) => hunkChosen(write.callId, hunk.index)).map((hunk) => hunk.index);
  const isUser = message.role === "user";

  const undo = async (checkpointId: string) => {
    setUndone((state) => ({ ...state, [checkpointId]: "pending" }));
    try {
      const headers = {
        "content-type": "application/json",
        ...(await localHeaders()),
      };
      const response = await fetch("/api/checkpoints", {
        method: "POST",
        headers,
        body: JSON.stringify({ id: checkpointId, rootPath }),
      });
      setUndone((state) => ({
        ...state,
        [checkpointId]: response.ok ? "done" : "error",
      }));
    } catch {
      setUndone((state) => ({ ...state, [checkpointId]: "error" }));
    }
  };

  if (message.kind === "update") {
    const count = (message.content.match(/^--- /gm) ?? []).length;
    return (
      <div className="msg-in mx-auto max-w-3xl">
        <details className="group border border-dashed border-[var(--line-strong)] bg-[var(--panel-2)]/60 px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] uppercase tracking-wider text-[var(--faint)] hover:text-[var(--muted)]">
            <ChevronRight className="h-3 w-3 transition group-open:rotate-90" />
            <GitBranch className="h-3 w-3" />
            {t("chat.contextUpdate")} · {count}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap border-t border-[var(--line)] pt-2 font-mono text-[11px] leading-relaxed text-[var(--muted)]">
            {message.content}
          </pre>
        </details>
      </div>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={cn("msg-in flex gap-2.5", isUser && "flex-row-reverse")}>
      <div
        className={cn(
          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center ring-1",
          isUser
            ? "bg-[var(--accent)]/10 ring-[var(--accent)]/25"
            : "bg-[var(--accent-2)]/10 ring-[var(--accent-2)]/25",
        )}
      >
        {isUser ? (
          <User className="h-3 w-3 text-[var(--accent)]" />
        ) : (
          <Bot className="h-3 w-3 text-[var(--accent-2)]" />
        )}
      </div>
      <div
        className={cn(
          "min-w-0 max-w-[85%] border px-3 py-2",
          isUser
            ? "border-[var(--accent)]/15 bg-[var(--accent)]/[0.06] text-[var(--ink)]"
            : "border-[var(--line)] bg-[var(--panel-2)]",
        )}
      >
        {isUser ? (
          <div className="whitespace-pre-wrap text-sm leading-relaxed">
            {message.content}
          </div>
        ) : (
          <div className="md text-sm">
            <MarkdownView>{message.content}</MarkdownView>
            {message.pending ? (
              <span className="cursor-blink text-[var(--accent)]">▍</span>
            ) : null}
          </div>
        )}

        {message.pendingApproval ? (
          <div className="mt-2 border border-[var(--warn)]/30 bg-[var(--warn)]/[0.05] p-2">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--warn)]" />
              <span className="min-w-0 flex-1 text-[11px] text-[var(--warn)]">
                {t("chat.approvalNeeded", {
                  count:
                    message.pendingApproval.writes.length +
                    message.pendingApproval.commands.length,
                })}
              </span>
              <button
                onClick={() => void resolveApproval(message.pendingApproval!.id, false)}
                disabled={busy}
                className="border border-[var(--line)] px-2 py-0.5 text-[11px] text-[var(--muted)] transition hover:text-[var(--ink)] disabled:opacity-40"
              >
                {t("chat.reject")}
              </button>
              <button
                onClick={() =>
                  void resolveApproval(
                    message.pendingApproval!.id,
                    [
                      ...message.pendingApproval!.writes.map((write) => {
                        const hunks = selectedHunks(write);
                        return {
                          callId: write.callId,
                          approved: hunks.length > 0,
                          hunks,
                        };
                      }),
                      ...message.pendingApproval!.commands.map((command) => ({
                        callId: command.callId,
                        approved: choiceFor(command.callId),
                      })),
                    ],
                  )
                }
                disabled={busy}
                className="border border-[var(--ok)]/40 bg-[var(--ok)]/10 px-2 py-0.5 text-[11px] text-[var(--ok)] transition hover:bg-[var(--ok)]/20 disabled:opacity-40"
              >
                {t("chat.approve")}
              </button>
            </div>
            <div className="mt-1.5 space-y-1">
              {message.pendingApproval.writes.map((write) => (
                <details
                  key={write.callId}
                  className="border border-[var(--line)] bg-[var(--panel-2)]"
                >
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1 font-mono text-[11px] text-[var(--faint)]">
                    <input
                      type="checkbox"
                      checked={choiceFor(write.callId)}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) =>
                        setWriteChoices((choices) => ({
                          ...choices,
                          [write.callId]: event.target.checked,
                        }))
                      }
                      className="accent-[var(--accent)]"
                      aria-label={t("chat.approve")}
                    />
                    <Wrench className="h-2.5 w-2.5 shrink-0" />
                    <span className="text-[var(--muted)]">{write.name}</span>
                    <span className="min-w-0 flex-1 truncate">{write.path}</span>
                    {!write.existed ? (
                      <span className="shrink-0 text-[var(--ok)]">{t("chat.newFile")}</span>
                    ) : null}
                  </summary>
                  <div className="space-y-1 border-t border-[var(--line)] p-1.5">
                    {write.hunks.map((hunk) => (
                      <div key={hunk.index} className="border border-[var(--line)]">
                        <label className="flex items-center gap-1.5 bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--faint)]">
                          <input
                            type="checkbox"
                            checked={hunkChosen(write.callId, hunk.index)}
                            onChange={(event) =>
                              setHunkChoices((choices) => ({
                                ...choices,
                                [write.callId]: {
                                  ...(choices[write.callId] ?? {}),
                                  [hunk.index]: event.target.checked,
                                },
                              }))
                            }
                            className="accent-[var(--accent)]"
                            aria-label={hunk.header}
                          />
                          <span className="truncate">{hunk.header}</span>
                        </label>
                        <pre className="max-h-32 overflow-auto px-1.5 py-1 font-mono text-[11px] leading-[1.5]">
                          {hunk.lines.map((line, index) => (
                            <div
                              key={index}
                              className={
                                line.startsWith("+")
                                  ? "text-[var(--ok)]"
                                  : line.startsWith("-")
                                    ? "text-[var(--danger)]"
                                    : "text-[var(--faint)]"
                              }
                            >
                              {line || " "}
                            </div>
                          ))}
                        </pre>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
              {message.pendingApproval.commands.map((command) => (
                <div
                  key={command.callId}
                  className="flex items-center gap-1.5 border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1 font-mono text-[11px] text-[var(--faint)]"
                >
                  <input
                    type="checkbox"
                    checked={choiceFor(command.callId)}
                    onChange={(event) =>
                      setWriteChoices((choices) => ({
                        ...choices,
                        [command.callId]: event.target.checked,
                      }))
                    }
                    className="accent-[var(--accent)]"
                    aria-label={t("chat.approve")}
                  />
                  <Terminal className="h-2.5 w-2.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate text-[var(--muted)]">
                    $ {command.program} {command.args.join(" ")}
                  </span>
                  {command.cwd ? <span className="shrink-0">{command.cwd}</span> : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {message.tools && message.tools.length > 0 ? (
          <details className="group mt-2 border border-[var(--line)] bg-[var(--panel)]/60">
            <summary className="flex cursor-pointer list-none items-center gap-1 px-2 py-1.5 text-[11px] uppercase tracking-wider text-[var(--faint)] hover:text-[var(--muted)]">
              <ChevronRight className="h-3 w-3 transition group-open:rotate-90" />
              {t("chat.actions")} · {message.tools.length}
            </summary>
            <ul className="border-t border-[var(--line)] px-2 py-1.5">
              {message.tools.map((tool, index) => {
                const state = tool.checkpointId ? undone[tool.checkpointId] : undefined;
                return (
                  <li
                    key={`${tool.name}-${index}`}
                    className="border-b border-[var(--line)]/60 py-1 last:border-0"
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--faint)]">
                      <Wrench className="h-2.5 w-2.5 shrink-0" />
                      <span className="shrink-0 text-[var(--muted)]">{tool.name}</span>
                      {tool.path ? (
                        <span className="min-w-0 flex-1 truncate">{tool.path}</span>
                      ) : (
                        <span className="flex-1" />
                      )}
                      <span
                        className={cn(
                          "max-w-[40%] shrink-0 truncate",
                          tool.ok ? "text-[var(--ok)]" : "text-[var(--danger)]",
                        )}
                        title={tool.summary}
                      >
                        {tool.summary}
                      </span>
                      {tool.checkpointId ? (
                        <button
                          onClick={() => void undo(tool.checkpointId!)}
                          disabled={state === "pending" || state === "done"}
                          className="shrink-0 underline decoration-dotted underline-offset-2 transition hover:text-[var(--ink)] disabled:opacity-50"
                        >
                          {state === "pending"
                            ? t("chat.restoring")
                            : state === "done"
                              ? t("chat.restored")
                              : state === "error"
                                ? t("chat.undoFailed")
                                : t("chat.undo")}
                        </button>
                      ) : null}
                    </div>
                    {tool.diff ? (
                      <pre className="mt-1 max-h-44 overflow-auto border border-[var(--line)] bg-[var(--panel-2)] p-1.5 font-mono text-[11px] leading-[1.5]">
                        {tool.diff.split("\n").map((line, lineIndex) => (
                          <div
                            key={lineIndex}
                            className={
                              line.startsWith("+")
                                ? "text-[var(--ok)]"
                                : line.startsWith("-")
                                  ? "text-[var(--danger)]"
                                  : "text-[var(--faint)]"
                            }
                          >
                            {line || " "}
                          </div>
                        ))}
                      </pre>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </details>
        ) : null}

        {message.reasoning ? (
          <details className="group mt-2 border border-[var(--line)] bg-[var(--panel)]/60">
            <summary className="flex cursor-pointer list-none items-center gap-1 px-2 py-1.5 text-[11px] uppercase tracking-wider text-[var(--faint)] hover:text-[var(--muted)]">
              <ChevronRight className="h-3 w-3 transition group-open:rotate-90" />
              {t("chat.reasoning")}
            </summary>
            <div className="max-h-56 overflow-y-auto whitespace-pre-wrap border-t border-[var(--line)] px-2 py-2 text-xs leading-relaxed text-[var(--muted)]">
              {message.reasoning}
            </div>
          </details>
        ) : null}

        <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--faint)]">
          {message.mode ? (
            <span className="uppercase tracking-wider text-[var(--muted)]">
              {message.mode}
            </span>
          ) : null}
          {message.model ? <span>{message.model}</span> : null}
          {message.downgraded && message.downgraded.length > 0 ? (
            <span className="text-[var(--warn)]/80" title={t("chat.downgradedHint")}>
              {t("chat.downgraded", { fields: message.downgraded.join(", ") })}
            </span>
          ) : null}
          {message.truncated ? (
            <span className="text-[var(--warn)]/80">{t("chat.truncated")}</span>
          ) : null}
          {message.wireOmitted ? (
            <span className="text-[var(--warn)]/80">
              {t("chat.wireOmitted", { count: message.wireOmitted })}
            </span>
          ) : null}
          {message.usage ? (
            <>
              <span>
                {t("chat.in")} {formatTokens(message.usage.promptTokens)}
              </span>
              <span className="text-[var(--accent)]/80">
                {t("chat.cached")} {formatTokens(message.usage.cachedTokens)}
              </span>
              <span>
                {t("chat.out")} {formatTokens(message.usage.completionTokens)}
              </span>
            </>
          ) : null}
          {canBranch ? (
            <button
              onClick={() =>
                useSynthStore.getState().branchConversation(index, branchName)
              }
              className="rounded p-0.5 opacity-60 transition hover:text-[var(--ink)] hover:opacity-100"
              aria-label={t("chat.branch")}
              title={t("chat.branch")}
            >
              <GitBranch className="h-3 w-3" />
            </button>
          ) : null}
          <button
            onClick={() => void copy()}
            className="rounded p-0.5 opacity-60 transition hover:text-[var(--ink)] hover:opacity-100"
            aria-label={t("common.copy")}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </button>
          {!isUser && isLast && canRegenerate ? (
            <button
              onClick={() => void regenerateLast()}
              className="rounded p-0.5 opacity-60 transition hover:text-[var(--ink)] hover:opacity-100"
              aria-label={t("chat.regenerate")}
              title={t("chat.regenerate")}
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
});

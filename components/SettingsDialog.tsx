"use client";

import { useState } from "react";
import { Check, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, Zap } from "lucide-react";
import { Field, GlassButton, GlassDialog, inputClass } from "./Glass";
import { useSynthStore } from "@/lib/store";
import {
  EFFORTS,
  THEME_IDS,
  type CustomModel,
  type Effort,
  type Locale,
  type ThemeId,
} from "@/lib/types";
import { useI18n } from "@/lib/use-i18n";
import { applyLanguage, applyTheme } from "@/lib/preferences";
import { themeLabelKey } from "@/lib/i18n";
import { contextWindowOf } from "@/lib/models";
import { PLUGINS } from "@/lib/plugins";
import { formatTokens } from "@/lib/usage";
import {
  MODEL_PRESETS,
  validateModelForm,
  type ModelForm,
  type ModelFormError,
} from "@/lib/models";
import { uid } from "@/lib/ids";
import { localHeaders } from "@/lib/client-api";
import { cn } from "@/lib/cn";

export type SettingsTab = "subq" | "models" | "plugins";

const EMPTY_FORM: ModelForm = {
  name: "",
  baseUrl: "",
  model: "",
  apiKey: "",
  sendReasoningEffort: false,
  supportsTools: true,
  contextWindow: "",
  priceInput: "",
  priceCached: "",
  priceOutput: "",
};

const THEME_SWATCHES: Record<ThemeId, string[]> = {
  "deep-space": ["#04060c", "#67e8f9", "#a78bfa"],
  paper: ["#f4f1ea", "#0b7a8c", "#6d4fc4"],
  "violet-hour": ["#0b0614", "#c4b5fd", "#67e8f9"],
};

export function SettingsDialog({
  open,
  onClose,
  tab,
  onTabChange,
}: {
  open: boolean;
  onClose: () => void;
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
}) {
  const apiKey = useSynthStore((s) => s.apiKey);
  const effort = useSynthStore((s) => s.effort);
  const language = useSynthStore((s) => s.language);
  const theme = useSynthStore((s) => s.theme);
  const customModels = useSynthStore((s) => s.customModels);
  const activeModelId = useSynthStore((s) => s.activeModelId);
  const activeWindow = contextWindowOf(customModels, activeModelId);
  const setApiKey = useSynthStore((s) => s.setApiKey);
  const setEffort = useSynthStore((s) => s.setEffort);
  const setLanguage = useSynthStore((s) => s.setLanguage);
  const setTheme = useSynthStore((s) => s.setTheme);
  const maxOutputTokens = useSynthStore((s) => s.maxOutputTokens);
  const plugins = useSynthStore((s) => s.plugins);
  const setPlugin = useSynthStore((s) => s.setPlugin);
  const setMaxOutputTokens = useSynthStore((s) => s.setMaxOutputTokens);
  const addCustomModel = useSynthStore((s) => s.addCustomModel);
  const updateCustomModel = useSynthStore((s) => s.updateCustomModel);
  const removeCustomModel = useSynthStore((s) => s.removeCustomModel);
  const setActiveModelId = useSynthStore((s) => s.setActiveModelId);
  const { t, locale } = useI18n();

  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftEffort, setDraftEffort] = useState<Effort>(effort);
  const [draftLanguage, setDraftLanguage] = useState<Locale>(language ?? locale);
  const [draftTheme, setDraftTheme] = useState<ThemeId>(theme ?? "deep-space");
  const [draftMaxTokens, setDraftMaxTokens] = useState(
    maxOutputTokens > 0 ? String(maxOutputTokens) : "",
  );
  const [reveal, setReveal] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ModelForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<ModelFormError | null>(null);
  const [presetId, setPresetId] = useState("custom");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latency?: number;
    error?: string;
    models?: string[];
  } | null>(null);

  const runTest = async (config: {
    provider: "subq" | "custom";
    baseUrl?: string;
    model?: string;
    apiKey: string;
  }) => {
    setTesting(true);
    setTestResult(null);
    try {
      const headers = {
        "content-type": "application/json",
        ...(config.apiKey ? { "x-model-api-key": config.apiKey } : {}),
        ...(await localHeaders()),
      };
      const response = await fetch("/api/test-model", {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: config.provider,
          baseUrl: config.baseUrl,
          model: config.model,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        latency?: number;
        error?: string;
        models?: string[];
      };
      setTestResult({
        ok: data.ok === true,
        latency: data.latency,
        error: data.error,
        models: data.models,
      });
    } catch (error) {
      setTestResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setTesting(false);
    }
  };


  const saveSubq = () => {
    setApiKey(draftKey.trim());
    setEffort(draftEffort);
    setLanguage(draftLanguage);
    setTheme(draftTheme);
    applyLanguage(draftLanguage);
    applyTheme(draftTheme);
    const parsed = Number(draftMaxTokens);
    setMaxOutputTokens(Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0);
    onClose();
  };

  const applyPreset = (id: string) => {
    setPresetId(id);
    const preset = MODEL_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setForm((current) => ({
      ...current,
      name: preset.label,
      baseUrl: preset.baseUrl,
      model: preset.model,
      contextWindow: String(preset.contextWindow),
    }));
  };

  const startEdit = (model: CustomModel) => {
    setEditingId(model.id);
    setForm({
      name: model.name,
      baseUrl: model.baseUrl,
      model: model.model,
      apiKey: model.apiKey,
      sendReasoningEffort: model.sendReasoningEffort,
      supportsTools: model.supportsTools !== false,
      contextWindow: model.contextWindow ? String(model.contextWindow) : "",
      priceInput: model.priceInput ? String(model.priceInput) : "",
      priceCached: model.priceCached ? String(model.priceCached) : "",
      priceOutput: model.priceOutput ? String(model.priceOutput) : "",
    });
    setFormError(null);
    setPresetId("custom");
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setPresetId("custom");
  };

  const saveModel = () => {
    const result = validateModelForm(form);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    if (editingId) {
      const existing = customModels.find((m) => m.id === editingId);
      updateCustomModel({
        ...result.value,
        id: editingId,
        createdAt: existing?.createdAt ?? Date.now(),
      });
    } else {
      const model: CustomModel = {
        ...result.value,
        id: uid(),
        createdAt: Date.now(),
      };
      addCustomModel(model);
      setActiveModelId(model.id);
    }
    resetForm();
  };

  return (
    <GlassDialog
      open={open}
      onClose={onClose}
      wide={tab === "models"}
      title={
        tab === "subq"
          ? t("settings.title")
          : tab === "models"
            ? t("models.title")
            : t("plugins.title")
      }
      subtitle={
        tab === "subq"
          ? t("settings.subtitle")
          : tab === "models"
            ? t("models.subtitle")
            : t("plugins.subtitle")
      }
      closeLabel={t("common.close")}
    >
      <div className="mb-5 flex gap-1 border-b border-[var(--line)] pb-2">
        {(["subq", "models", "plugins"] as SettingsTab[]).map((value) => (
          <button
            key={value}
            onClick={() => onTabChange(value)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs transition",
              tab === value
                ? "bg-[var(--accent)]/10 text-[var(--accent)]"
                : "text-[var(--faint)] hover:text-[var(--ink)]",
            )}
          >
            {t(
              value === "subq"
                ? "settings.tab.subq"
                : value === "models"
                  ? "settings.tab.models"
                  : "settings.tab.plugins",
            )}
          </button>
        ))}
      </div>

      {tab === "subq" ? (
        <div className="space-y-5">
          <Field label={t("settings.apiKey")} hint={t("settings.apiKeyHint")}>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--faint)]" />
              <input
                className={`${inputClass} pl-9 pr-10`}
                type={reveal ? "text" : "password"}
                value={draftKey}
                onChange={(event) => setDraftKey(event.target.value)}
                placeholder="sk-subq-..."
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                onClick={() => setReveal((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--faint)] hover:text-[var(--ink)]"
                aria-label={reveal ? t("settings.hideKey") : t("settings.showKey")}
              >
                {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <div className="flex items-center gap-2">
            <GlassButton
              size="sm"
              onClick={() =>
                void runTest({ provider: "subq", apiKey: draftKey.trim() })
              }
              disabled={testing || !draftKey.trim()}
            >
              <Zap className="h-3.5 w-3.5" />
              {testing ? t("models.testing") : t("models.test")}
            </GlassButton>
            {testResult ? <TestResult result={testResult} /> : null}
          </div>

          <Field label={t("settings.reasoning")} hint={t("settings.reasoningHint")}>
            <div className="grid grid-cols-3 gap-2">
              {EFFORTS.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDraftEffort(value)}
                  className={cn(
                    "rounded-xl border px-2 py-2 text-xs uppercase tracking-wide transition",
                    draftEffort === value
                      ? "border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--accent)]"
                      : "border-[var(--line)] bg-[var(--panel-2)] text-[var(--muted)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]",
                  )}
                >
                  {value}
                </button>
              ))}
            </div>
          </Field>

          <Field label={t("settings.maxOutput")} hint={t("settings.maxOutputHint")}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={draftMaxTokens}
              onChange={(event) => setDraftMaxTokens(event.target.value)}
              placeholder="0"
            />
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={t("settings.language")}>
              <div className="grid grid-cols-2 gap-2">
                {(["en", "zh"] as Locale[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDraftLanguage(value)}
                    className={cn(
                      "rounded-xl border px-2 py-2 text-xs transition",
                      draftLanguage === value
                        ? "border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--accent)]"
                        : "border-[var(--line)] bg-[var(--panel-2)] text-[var(--muted)] hover:text-[var(--ink)]",
                    )}
                  >
                    {t(value === "en" ? "language.en" : "language.zh")}
                  </button>
                ))}
              </div>
            </Field>

            <Field label={t("settings.theme")}>
              <div className="grid gap-1.5">
                {THEME_IDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDraftTheme(value)}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-2 py-1.5 text-left text-xs transition",
                      draftTheme === value
                        ? "border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--ink)]"
                        : "border-[var(--line)] bg-[var(--panel-2)] text-[var(--muted)] hover:text-[var(--ink)]",
                    )}
                  >
                    <span className="flex overflow-hidden rounded-full ring-1 ring-[var(--line)]">
                      {THEME_SWATCHES[value].map((color) => (
                        <span key={color} className="h-3 w-3" style={{ background: color }} />
                      ))}
                    </span>
                    <span className="flex-1">{t(themeLabelKey(value))}</span>
                    {draftTheme === value ? <Check className="h-3 w-3" /> : null}
                  </button>
                ))}
              </div>
            </Field>
          </div>

          <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3 font-mono text-[12px] leading-relaxed text-[var(--faint)]">
            <div>
              <span className="text-[var(--muted)]">{t("settings.model")}</span> · subq-savant-1.4
            </div>
            <div>
              <span className="text-[var(--muted)]">{t("settings.endpoint")}</span> · https://api.subq.ai/v1
            </div>
            <div>
              <span className="text-[var(--muted)]">{t("settings.context")}</span> ·{" "}
              {t("settings.contextValue", { window: formatTokens(activeWindow) })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <GlassButton variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </GlassButton>
            <GlassButton variant="primary" onClick={saveSubq}>
              {t("common.save")}
            </GlassButton>
          </div>
        </div>
      ) : tab === "plugins" ? (
        <div className="space-y-5">
          {(["context", "tools", "ui"] as const).map((group) => (
            <div key={group}>
              <div className="mb-2 text-[11px] uppercase tracking-wider text-[var(--faint)]">
                {t(
                  group === "context"
                    ? "plugins.group.context"
                    : group === "tools"
                      ? "plugins.group.tools"
                      : "plugins.group.ui",
                )}
              </div>
              <div className="space-y-1.5">
                {PLUGINS.filter((plugin) => plugin.group === group).map((plugin) => (
                  <label
                    key={plugin.id}
                    className="flex items-start gap-2 border border-[var(--line)] bg-[var(--panel-2)] px-2.5 py-2"
                  >
                    <input
                      type="checkbox"
                      checked={plugins[plugin.id]}
                      onChange={(event) =>
                        setPlugin(plugin.id, event.target.checked)
                      }
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span>
                      <span className="block text-xs text-[var(--ink)]">
                        {t(plugin.labelKey)}
                      </span>
                      <span className="block text-[11px] leading-relaxed text-[var(--faint)]">
                        {t(plugin.hintKey)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            {customModels.length === 0 ? (
              <p className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-3 py-4 text-xs text-[var(--faint)]">
                {t("models.empty")}
              </p>
            ) : null}
            {customModels.map((model) => (
              <div
                key={model.id}
                className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-[var(--ink)]">
                        {model.name}
                      </span>
                      {activeModelId === model.id ? (
                        <span className="shrink-0 rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-1.5 text-[11px] uppercase tracking-wider text-[var(--accent)]">
                          {t("models.active")}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-[var(--faint)]">
                      {model.model} · {model.baseUrl}
                    </span>
                  </span>
                  {activeModelId === model.id ? null : (
                    <button
                      onClick={() => setActiveModelId(model.id)}
                      className="shrink-0 rounded-md px-1.5 py-1 text-[11px] text-[var(--accent)] hover:bg-[var(--accent)]/10"
                    >
                      {t("models.use")}
                    </button>
                  )}
                  <button
                    onClick={() => startEdit(model)}
                    className="shrink-0 rounded-md p-1 text-[var(--faint)] hover:text-[var(--ink)]"
                    aria-label={t("models.edit")}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    onClick={() => setPendingDelete(model.id)}
                    className="shrink-0 rounded-md p-1 text-[var(--faint)] hover:text-[var(--danger)]"
                    aria-label={t("models.delete")}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                {pendingDelete === model.id ? (
                  <div className="mt-2 flex justify-end gap-1">
                    <button
                      onClick={() => setPendingDelete(null)}
                      className="rounded px-1.5 py-0.5 text-[11px] text-[var(--faint)] hover:text-[var(--ink)]"
                    >
                      {t("common.cancel")}
                    </button>
                    <button
                      onClick={() => {
                        removeCustomModel(model.id);
                        setPendingDelete(null);
                        if (editingId === model.id) resetForm();
                      }}
                      className="rounded bg-[var(--danger)]/15 px-1.5 py-0.5 text-[11px] text-[var(--danger)] hover:bg-[var(--danger)]/25"
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)]/50 p-3">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                {editingId ? t("models.edit") : t("models.add")}
              </span>
              {editingId ? (
                <button
                  onClick={resetForm}
                  className="text-[11px] text-[var(--faint)] hover:text-[var(--ink)]"
                >
                  {t("models.cancel")}
                </button>
              ) : null}
            </div>

            <div className="space-y-3">
              <Field label={t("models.preset")}>
                <select
                  className={inputClass}
                  value={presetId}
                  onChange={(event) => applyPreset(event.target.value)}
                >
                  <option value="custom">{t("models.presetCustom")}</option>
                  {MODEL_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("models.baseUrl")} hint={t("models.baseUrlHint")}>
                  <input
                    className={inputClass}
                    value={form.baseUrl}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, baseUrl: event.target.value }))
                    }
                    placeholder="https://api.openai.com/v1"
                    spellCheck={false}
                  />
                </Field>
                <Field label={t("models.modelId")}>
                  <input
                    className={inputClass}
                    value={form.model}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, model: event.target.value }))
                    }
                    placeholder="gpt-4o"
                    spellCheck={false}
                  />
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("models.name")} hint={t("models.nameHint")}>
                  <input
                    className={inputClass}
                    value={form.name}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, name: event.target.value }))
                    }
                    placeholder="My model"
                  />
                </Field>
                <Field label={t("models.apiKey")} hint={t("models.apiKeyHint")}>
                  <input
                    className={inputClass}
                    type="password"
                    value={form.apiKey}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, apiKey: event.target.value }))
                    }
                    placeholder="sk-..."
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex items-start gap-2 border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2">
                  <input
                    type="checkbox"
                    checked={form.sendReasoningEffort}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, sendReasoningEffort: event.target.checked }))
                    }
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span>
                    <span className="block text-xs text-[var(--ink)]">
                      {t("models.sendEffort")}
                    </span>
                    <span className="block text-[11px] leading-relaxed text-[var(--faint)]">
                      {t("models.sendEffortHint")}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2">
                  <input
                    type="checkbox"
                    checked={form.supportsTools}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, supportsTools: event.target.checked }))
                    }
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span>
                    <span className="block text-xs text-[var(--ink)]">
                      {t("models.supportsTools")}
                    </span>
                    <span className="block text-[11px] leading-relaxed text-[var(--faint)]">
                      {t("models.supportsToolsHint")}
                    </span>
                  </span>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("models.contextWindow")} hint={t("models.contextWindowHint")}>
                  <input
                    className={inputClass}
                    inputMode="numeric"
                    value={form.contextWindow}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, contextWindow: event.target.value }))
                    }
                    placeholder="128000"
                  />
                </Field>
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--muted)]">
                    {t("models.pricing")}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ["priceInput", "models.priceInput"],
                        ["priceCached", "models.priceCached"],
                        ["priceOutput", "models.priceOutput"],
                      ] as const
                    ).map(([field, key]) => (
                      <label key={field} className="block">
                        <span className="mb-0.5 block text-[11px] text-[var(--faint)]">
                          {t(key)}
                        </span>
                        <input
                          className={inputClass}
                          inputMode="decimal"
                          value={form[field]}
                          onChange={(event) =>
                            setForm((f) => ({ ...f, [field]: event.target.value }))
                          }
                          placeholder="0"
                        />
                      </label>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--faint)]">
                    {t("models.pricingHint")}
                  </p>
                </div>
              </div>

              {formError ? (
                <p className="text-[12px] text-[var(--danger)]">
                  {t(formError === "baseUrl" ? "models.errorBaseUrl" : "models.errorModel")}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <GlassButton
                  size="sm"
                  onClick={() =>
                    void runTest({
                      provider: "custom",
                      baseUrl: form.baseUrl,
                      model: form.model,
                      apiKey: form.apiKey,
                    })
                  }
                  disabled={testing || !form.baseUrl.trim()}
                >
                  <Zap className="h-3.5 w-3.5" />
                  {testing ? t("models.testing") : t("models.test")}
                </GlassButton>
                {testResult ? <TestResult result={testResult} /> : null}
                <GlassButton variant="primary" size="sm" onClick={saveModel}>
                  <Plus className="h-3.5 w-3.5" />
                  {editingId ? t("models.update") : t("models.save")}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </GlassDialog>
  );
}

function TestResult({
  result,
}: {
  result: { ok: boolean; latency?: number; error?: string; models?: string[] };
}) {
  const { t } = useI18n();
  return (
    <span
      className={
        result.ok
          ? "flex items-center gap-1 text-[11px] text-[var(--ok)]"
          : "flex min-w-0 items-center gap-1 text-[11px] text-[var(--danger)]"
      }
      title={result.error}
    >
      {result.ok ? (
        <>
          <Check className="h-3 w-3" />
          {t("models.testOk", { ms: result.latency ?? 0 })}
          {result.models && result.models.length > 0 ? (
            <span className="text-[var(--faint)]">· {result.models.length}</span>
          ) : null}
        </>
      ) : (
        <span className="max-w-[260px] truncate">
          {t("models.testFailed")} · {result.error ?? ""}
        </span>
      )}
    </span>
  );
}

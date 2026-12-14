"use client";

import { useSynthStore } from "./store";
import { THEME_IDS, type Locale, type ThemeId } from "./types";

export const DEFAULT_THEME: ThemeId = "deep-space";

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (THEME_IDS as string[]).includes(value);
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}

export function applyLanguage(locale: Locale): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  }
}

/** Resolve and persist the language on first boot, honouring the browser. */
export function resolveLanguage(): Locale {
  const state = useSynthStore.getState();
  if (state.language) return state.language;
  const nav =
    typeof navigator !== "undefined" ? navigator.language.toLowerCase() : "en";
  const detected: Locale = nav.startsWith("zh") ? "zh" : "en";
  state.setLanguage(detected);
  return detected;
}

export function resolveTheme(): ThemeId {
  const state = useSynthStore.getState();
  if (state.theme && isThemeId(state.theme)) return state.theme;
  state.setTheme(DEFAULT_THEME);
  return DEFAULT_THEME;
}

/** Apply persisted preferences to the document after rehydration. */
export function initPreferences(): { locale: Locale; theme: ThemeId } {
  const theme = resolveTheme();
  applyTheme(theme);
  const locale = resolveLanguage();
  applyLanguage(locale);
  return { locale, theme };
}

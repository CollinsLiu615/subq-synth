"use client";

import { translate, type MessageKey } from "./i18n";
import { useSynthStore } from "./store";
import type { Locale } from "./types";

export function useI18n(): {
  locale: Locale;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
} {
  const language = useSynthStore((s) => s.language);
  const locale: Locale = language ?? "en";
  return {
    locale,
    t: (key, vars) => translate(locale, key, vars),
  };
}

import { createContext, useContext } from "react";
import { en } from "./locales/en";
import { ko } from "./locales/ko";

// ── Locale types ────────────────────────────────────────────────
export type ResolvedLocale = "en" | "ko";
export type Locale = ResolvedLocale | "system";

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

const localeMap: Record<ResolvedLocale, Messages> = { en, ko };

// ── Locale resolution ───────────────────────────────────────────
export function resolveLocale(locale: Locale): ResolvedLocale {
  if (locale === "system") {
    const lang = navigator.language;
    if (lang.startsWith("ko")) return "ko";
    return "en";
  }
  return locale;
}

// ── Translation function ────────────────────────────────────────
export function t(messages: Messages, key: MessageKey, params?: Record<string, string | number>): string {
  let msg = messages[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      msg = msg.replace(`{${k}}`, String(v));
    }
  }
  return msg;
}

export function getMessages(locale: Locale): Messages {
  return localeMap[resolveLocale(locale)];
}

// ── React Context ───────────────────────────────────────────────
export interface I18nContextValue {
  locale: Locale;
  messages: Messages;
}

export const I18nContext = createContext<I18nContextValue>({
  locale: "en",
  messages: en,
});

export function useI18n() {
  const { locale, messages } = useContext(I18nContext);
  return {
    locale,
    messages,
    t: (key: MessageKey, params?: Record<string, string | number>) => t(messages, key, params),
  };
}

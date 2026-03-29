import { createContext, useContext } from "react";
import { type ThemeName, type CatppuccinPalette, themes, getXtermTheme } from "./theme";
import type { Locale } from "./i18n";
import type { ITheme } from "@xterm/xterm";

// ── App configuration types ─────────────────────────────────────
export interface FontConfig {
  family: string;
  size: number;
  lineHeight: number;
}

export interface TerminalColors {
  background?: string;
  foreground?: string;
  cursor?: string;
  selectionBackground?: string;
}

export interface AppConfig {
  theme: ThemeName;
  font: FontConfig;
  locale: Locale;
  terminalColors?: TerminalColors;
}

const VALID_LOCALES = ["en", "ko", "system"];

// ── Defaults ────────────────────────────────────────────────────
export const DEFAULT_FONT: FontConfig = {
  family: '"SF Mono", "Menlo", "Monaco", monospace',
  size: 14,
  lineHeight: 1.2,
};

export const DEFAULT_LOCALE: Locale = "system";

export const DEFAULT_CONFIG: AppConfig = {
  theme: "mocha",
  font: { ...DEFAULT_FONT },
  locale: DEFAULT_LOCALE,
};

// ── localStorage persistence ────────────────────────────────────
const STORAGE_KEY = "smarterm-config";

export function loadConfig(): AppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG, font: { ...DEFAULT_FONT } };
    const parsed = JSON.parse(raw);
    const tc = parsed.terminalColors;
    const terminalColors: TerminalColors | undefined = tc && typeof tc === "object" ? {
      ...(typeof tc.background === "string" && { background: tc.background }),
      ...(typeof tc.foreground === "string" && { foreground: tc.foreground }),
      ...(typeof tc.cursor === "string" && { cursor: tc.cursor }),
      ...(typeof tc.selectionBackground === "string" && { selectionBackground: tc.selectionBackground }),
    } : undefined;
    return {
      theme: parsed.theme && parsed.theme in themes ? parsed.theme : DEFAULT_CONFIG.theme,
      font: {
        family: typeof parsed.font?.family === "string" ? parsed.font.family : DEFAULT_FONT.family,
        size: typeof parsed.font?.size === "number" ? parsed.font.size : DEFAULT_FONT.size,
        lineHeight: typeof parsed.font?.lineHeight === "number" ? parsed.font.lineHeight : DEFAULT_FONT.lineHeight,
      },
      locale: VALID_LOCALES.includes(parsed.locale) ? parsed.locale : DEFAULT_LOCALE,
      ...(terminalColors && Object.keys(terminalColors).length > 0 && { terminalColors }),
    };
  } catch {
    return { ...DEFAULT_CONFIG, font: { ...DEFAULT_FONT } };
  }
}

export function saveConfig(config: AppConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // localStorage may be unavailable
  }
}

// ── Used fonts tracking ─────────────────────────────────────────
const USED_FONTS_KEY = "smarterm-used-fonts";

export function getUsedFonts(): string[] {
  try {
    const raw = localStorage.getItem(USED_FONTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function addUsedFont(family: string): void {
  const fonts = getUsedFonts().filter((f) => f !== family);
  fonts.unshift(family);
  try {
    localStorage.setItem(USED_FONTS_KEY, JSON.stringify(fonts.slice(0, 10)));
  } catch {
    // localStorage may be unavailable
  }
}

// ── Derived helpers ─────────────────────────────────────────────
export function getPalette(config: AppConfig): CatppuccinPalette {
  return themes[config.theme];
}

export function getXtermThemeFromConfig(config: AppConfig): ITheme {
  const base = getXtermTheme(themes[config.theme]);
  const c = config.terminalColors;
  if (!c) return base;
  return {
    ...base,
    ...(c.background && { background: c.background }),
    ...(c.foreground && { foreground: c.foreground }),
    ...(c.cursor && { cursor: c.cursor }),
    ...(c.selectionBackground && { selectionBackground: c.selectionBackground }),
  };
}

// ── React Context ───────────────────────────────────────────────
export interface AppConfigContextValue {
  config: AppConfig;
  palette: CatppuccinPalette;
  setConfig: (config: AppConfig) => void;
}

export const AppConfigContext = createContext<AppConfigContextValue>({
  config: DEFAULT_CONFIG,
  palette: themes[DEFAULT_CONFIG.theme],
  setConfig: () => {},
});

export function useAppConfig() {
  return useContext(AppConfigContext);
}

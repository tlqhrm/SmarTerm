import type { ITheme } from "@xterm/xterm";

// ── Catppuccin color palette type ───────────────────────────────
export interface CatppuccinPalette {
  crust: string;
  mantle: string;
  base: string;
  surface0: string;
  surface1: string;
  surface2: string;
  overlay0: string;
  overlay1: string;
  subtext0: string;
  subtext1: string;
  text: string;
  rosewater: string;
  flamingo: string;
  pink: string;
  mauve: string;
  red: string;
  maroon: string;
  peach: string;
  yellow: string;
  green: string;
  teal: string;
  sky: string;
  sapphire: string;
  blue: string;
  lavender: string;
}

// ── Catppuccin Latte (light) ────────────────────────────────────
export const latte: CatppuccinPalette = {
  crust: "#dce0e8",
  mantle: "#e6e9ef",
  base: "#eff1f5",
  surface0: "#ccd0da",
  surface1: "#bcc0cc",
  surface2: "#acb0be",
  overlay0: "#9ca0b0",
  overlay1: "#8c8fa1",
  subtext0: "#6c6f85",
  subtext1: "#5c5f77",
  text: "#4c4f69",
  rosewater: "#dc8a78",
  flamingo: "#dd7878",
  pink: "#ea76cb",
  mauve: "#8839ef",
  red: "#d20f39",
  maroon: "#e64553",
  peach: "#fe640b",
  yellow: "#df8e1d",
  green: "#40a02b",
  teal: "#179299",
  sky: "#04a5e5",
  sapphire: "#209fb5",
  blue: "#1e66f5",
  lavender: "#7287fd",
};

// ── Catppuccin Frappe ───────────────────────────────────────────
export const frappe: CatppuccinPalette = {
  crust: "#232634",
  mantle: "#292c3c",
  base: "#303446",
  surface0: "#414559",
  surface1: "#51576d",
  surface2: "#626880",
  overlay0: "#737994",
  overlay1: "#838ba7",
  subtext0: "#a5adce",
  subtext1: "#b5bfe2",
  text: "#c6d0f5",
  rosewater: "#f2d5cf",
  flamingo: "#eebebe",
  pink: "#f4b8e4",
  mauve: "#ca9ee6",
  red: "#e78284",
  maroon: "#ea999c",
  peach: "#ef9f76",
  yellow: "#e5c890",
  green: "#a6d189",
  teal: "#81c8be",
  sky: "#99d1db",
  sapphire: "#85c1dc",
  blue: "#8caaee",
  lavender: "#babbf1",
};

// ── Catppuccin Macchiato ────────────────────────────────────────
export const macchiato: CatppuccinPalette = {
  crust: "#181926",
  mantle: "#1e2030",
  base: "#24273a",
  surface0: "#363a4f",
  surface1: "#494d64",
  surface2: "#5b6078",
  overlay0: "#6e738d",
  overlay1: "#8087a2",
  subtext0: "#a5adcb",
  subtext1: "#b8c0e0",
  text: "#cad3f5",
  rosewater: "#f4dbd6",
  flamingo: "#f0c6c6",
  pink: "#f5bde6",
  mauve: "#c6a0f6",
  red: "#ed8796",
  maroon: "#ee99a0",
  peach: "#f5a97f",
  yellow: "#eed49f",
  green: "#a6da95",
  teal: "#8bd5ca",
  sky: "#91d7e3",
  sapphire: "#7dc4e4",
  blue: "#8aadf4",
  lavender: "#b7bdf8",
};

// ── Catppuccin Mocha (default dark) ─────────────────────────────
export const mocha: CatppuccinPalette = {
  crust: "#11111b",
  mantle: "#181825",
  base: "#1e1e2e",
  surface0: "#313244",
  surface1: "#45475a",
  surface2: "#585b70",
  overlay0: "#6c7086",
  overlay1: "#7f849c",
  subtext0: "#a6adc8",
  subtext1: "#bac2de",
  text: "#cdd6f4",
  rosewater: "#f5e0dc",
  flamingo: "#f2cdcd",
  pink: "#f5c2e7",
  mauve: "#cba6f7",
  red: "#f38ba8",
  maroon: "#eba0ac",
  peach: "#fab387",
  yellow: "#f9e2af",
  green: "#a6e3a1",
  teal: "#94e2d5",
  sky: "#89dceb",
  sapphire: "#74c7ec",
  blue: "#89b4fa",
  lavender: "#b4befe",
};

// ── Theme name → palette map ────────────────────────────────────
export type ThemeName = "mocha" | "macchiato" | "frappe" | "latte";

export const themes: Record<ThemeName, CatppuccinPalette> = {
  mocha,
  macchiato,
  frappe,
  latte,
};

// ── Build xterm ITheme from palette ─────────────────────────────
export function getXtermTheme(palette: CatppuccinPalette): ITheme {
  return {
    background: palette.base,
    foreground: palette.text,
    cursor: palette.rosewater,
    selectionBackground: palette.surface2,
    black: palette.surface1,
    red: palette.red,
    green: palette.green,
    yellow: palette.yellow,
    blue: palette.blue,
    magenta: palette.pink,
    cyan: palette.teal,
    white: palette.subtext1,
    brightBlack: palette.surface2,
    brightRed: palette.red,
    brightGreen: palette.green,
    brightYellow: palette.yellow,
    brightBlue: palette.blue,
    brightMagenta: palette.pink,
    brightCyan: palette.teal,
    brightWhite: palette.subtext0,
  };
}

// ── Legacy export (backward compat during migration) ────────────
export const xtermTheme = getXtermTheme(mocha);

import type { MessageKey } from "./i18n";

// ── Keybinding action identifiers ───────────────────────────────
export type Action =
  | "new-tab"
  | "tab-1" | "tab-2" | "tab-3" | "tab-4" | "tab-5"
  | "tab-6" | "tab-7" | "tab-8" | "tab-9"
  | "split-horizontal"
  | "split-vertical"
  | "close-pane"
  | "focus-next-pane"
  | "focus-prev-pane"
  | "toggle-broadcast"
  | "open-settings"
  | "find"
  | "save-bookmark"
  | "clear-terminal"
  | "command-search"
  | "command-palette"
  | "toggle-ai";

export interface KeyBinding {
  action: Action;
  labelKey: MessageKey;
  labelParams?: Record<string, string | number>;
  key: string;           // e.g. "t", "d", ","
  meta?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

// ── Default keybindings (macOS-centric) ─────────────────────────
export const DEFAULT_KEYBINDINGS: KeyBinding[] = [
  // Tab management
  { action: "new-tab",       labelKey: "kb.newTab",            key: "t", meta: true },
  { action: "close-pane",     labelKey: "kb.closePane",         key: "w", meta: true },
  { action: "tab-1",         labelKey: "kb.tab", labelParams: { n: 1 }, key: "1", meta: true },
  { action: "tab-2",         labelKey: "kb.tab", labelParams: { n: 2 }, key: "2", meta: true },
  { action: "tab-3",         labelKey: "kb.tab", labelParams: { n: 3 }, key: "3", meta: true },
  { action: "tab-4",         labelKey: "kb.tab", labelParams: { n: 4 }, key: "4", meta: true },
  { action: "tab-5",         labelKey: "kb.tab", labelParams: { n: 5 }, key: "5", meta: true },
  { action: "tab-6",         labelKey: "kb.tab", labelParams: { n: 6 }, key: "6", meta: true },
  { action: "tab-7",         labelKey: "kb.tab", labelParams: { n: 7 }, key: "7", meta: true },
  { action: "tab-8",         labelKey: "kb.tab", labelParams: { n: 8 }, key: "8", meta: true },
  { action: "tab-9",         labelKey: "kb.tab", labelParams: { n: 9 }, key: "9", meta: true },

  // Split panes
  { action: "split-horizontal", labelKey: "kb.splitHorizontal", key: "d", meta: true },
  { action: "split-vertical",   labelKey: "kb.splitVertical",   key: "d", meta: true, shift: true },
  { action: "focus-next-pane",  labelKey: "kb.focusNextPane",   key: "]", meta: true },
  { action: "focus-prev-pane",  labelKey: "kb.focusPrevPane",   key: "[", meta: true },

  // Broadcast
  { action: "toggle-broadcast",  labelKey: "kb.broadcastInput",  key: "i", meta: true, shift: true },

  // Find
  { action: "find",             labelKey: "kb.find",            key: "f", meta: true },

  // Bookmarks
  { action: "save-bookmark",    labelKey: "kb.saveBookmark",    key: "s", meta: true, shift: true },

  // Terminal
  { action: "clear-terminal",   labelKey: "kb.clearTerminal",   key: "k", meta: true },

  // Command search
  { action: "command-search",   labelKey: "kb.commandSearch",   key: "y", meta: true },

  // Command palette
  { action: "command-palette",  labelKey: "kb.commandPalette",  key: "p", meta: true, shift: true },

  // AI
  { action: "toggle-ai",        labelKey: "kb.toggleAI",        key: "a", meta: true, shift: true },

  // Settings
  { action: "open-settings",    labelKey: "kb.openSettings",    key: ",", meta: true },
];

// ── Match keyboard event to action ──────────────────────────────
export function matchAction(
  e: KeyboardEvent,
  bindings: KeyBinding[] = DEFAULT_KEYBINDINGS,
): Action | null {
  for (const b of bindings) {
    if (
      e.key.toLowerCase() === b.key.toLowerCase() &&
      !!e.metaKey === !!b.meta &&
      !!e.ctrlKey === !!b.ctrl &&
      !!e.altKey === !!b.alt &&
      !!e.shiftKey === !!b.shift
    ) {
      return b.action;
    }
  }
  return null;
}

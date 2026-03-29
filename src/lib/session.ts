import type { SplitNode } from "./split-utils";

// ── Serializable session types ─────────────────────────────────
export interface SavedTab {
  title: string;
  layout: SplitNode;
  activePanelId: string;
  panelCwdMap: Record<string, string>;
}

export interface SavedSession {
  tabs: SavedTab[];
  activeTabIndex: number;
}

const SESSION_KEY = "smarterm-session";

export function saveSession(session: SavedSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch { /* localStorage may be unavailable */ }
}

export function loadSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    return parsed as SavedSession;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch { /* */ }
}

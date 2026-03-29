import type { SavedSession } from "./session";

// ── Bookmark data model ──────────────────────────────────────

export interface SessionBookmark {
  id: string;
  name: string;
  snapshot: SavedSession;
  createdAt: number;
  updatedAt: number;
}

// ── localStorage persistence ─────────────────────────────────

const STORAGE_KEY = "smarterm-bookmarks";

export function loadBookmarks(): SessionBookmark[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveBookmarks(bookmarks: SessionBookmark[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks));
  } catch {}
}

export function generateBookmarkId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

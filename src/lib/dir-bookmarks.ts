// ── Directory Bookmark data model ─────────────────────────────

export interface DirBookmark {
  id: string;
  name: string;
  path: string;
  createdAt: number;
}

// ── localStorage persistence ────────────────────────────────────

const STORAGE_KEY = "smarterm-dir-bookmarks";

export function loadDirBookmarks(): DirBookmark[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveDirBookmarks(bookmarks: DirBookmark[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks));
  } catch {}
}

export function generateDirBookmarkId(): string {
  return "db-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ── Helpers ──────────────────────────────────────────────────────

export function getBasename(path: string): string {
  const parts = path.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || path;
}

export function shortenPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+/, "~");
}

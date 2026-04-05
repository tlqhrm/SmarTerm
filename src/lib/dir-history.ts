export interface DirVisit {
  path: string;
  visitCount: number;
  lastVisited: number; // timestamp ms
}

const STORAGE_KEY = "smarterm-dir-history";
const MAX_ENTRIES = 500;

export function loadDirHistory(): DirVisit[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveDirHistory(visits: DirVisit[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(visits));
}

/** Frecency score: visitCount × recencyWeight */
export function computeFrecency(visit: DirVisit): number {
  const hoursSince = (Date.now() - visit.lastVisited) / (1000 * 60 * 60);
  const recencyWeight = 1 / (1 + hoursSince / 6);
  return visit.visitCount * recencyWeight;
}

/** Record a directory visit. Returns updated array. */
export function recordDirVisit(visits: DirVisit[], path: string): DirVisit[] {
  // Skip home directory
  const home = getHomePath();
  if (path === home || path === "~") return visits;

  const now = Date.now();
  const idx = visits.findIndex((v) => v.path === path);

  let updated: DirVisit[];
  if (idx >= 0) {
    updated = [...visits];
    updated[idx] = {
      ...updated[idx],
      visitCount: updated[idx].visitCount + 1,
      lastVisited: now,
    };
  } else {
    updated = [...visits, { path, visitCount: 1, lastVisited: now }];
  }

  // Cap at MAX_ENTRIES — drop lowest frecency
  if (updated.length > MAX_ENTRIES) {
    updated.sort((a, b) => computeFrecency(b) - computeFrecency(a));
    updated = updated.slice(0, MAX_ENTRIES);
  }

  return updated;
}

/** Get visits sorted by frecency (highest first) */
export function getFrecent(visits: DirVisit[], limit = 50): DirVisit[] {
  return [...visits]
    .sort((a, b) => computeFrecency(b) - computeFrecency(a))
    .slice(0, limit);
}

/** Get visits sorted by most recent first */
export function getRecent(visits: DirVisit[], limit = 50): DirVisit[] {
  return [...visits]
    .sort((a, b) => b.lastVisited - a.lastVisited)
    .slice(0, limit);
}

function getHomePath(): string {
  // Tauri app on macOS/Linux: HOME env is not directly available,
  // but CWD paths typically start with /Users/xxx or /home/xxx
  // We match the first two segments as home
  return "";  // Effectively disables home-skip; revisit if needed
}

/** Format relative time for display */
export function formatRelativeTime(timestamp: number, lang: "ko" | "en"): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return lang === "ko" ? "방금" : "just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return lang === "ko" ? `${minutes}분 전` : `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return lang === "ko" ? `${hours}시간 전` : `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return lang === "ko" ? `${days}일 전` : `${days}d ago`;

  const months = Math.floor(days / 30);
  return lang === "ko" ? `${months}개월 전` : `${months}mo ago`;
}

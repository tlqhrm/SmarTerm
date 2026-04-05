// ── Command History Data Model ────────────────────────────────

export interface HistoryEntry {
  id: string;
  command: string;
  cwd?: string;
  sshHost?: string;
  executedAt: number;
}

const STORAGE_KEY = "smarterm-history";
const MAX_ENTRIES = 10_000;

// ── CRUD ──────────────────────────────────────────────────────

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* corrupted */ }
  return [];
}

export function saveHistory(entries: HistoryEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch { /* quota */ }
}

export function addEntry(
  entries: HistoryEntry[],
  command: string,
  cwd?: string,
  sshHost?: string,
): HistoryEntry[] {
  const trimmed = command.trim();
  if (!trimmed) return entries;

  const entry: HistoryEntry = {
    id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    command: trimmed,
    cwd,
    sshHost,
    executedAt: Date.now(),
  };

  const updated = [entry, ...entries].slice(0, MAX_ENTRIES);
  saveHistory(updated);
  return updated;
}

// ── Search ────────────────────────────────────────────────────

export function searchHistory(entries: HistoryEntry[], query: string): HistoryEntry[] {
  if (!query.trim()) return entries;
  const lower = query.toLowerCase();
  return entries.filter(
    (e) =>
      e.command.toLowerCase().includes(lower) ||
      e.cwd?.toLowerCase().includes(lower) ||
      e.sshHost?.toLowerCase().includes(lower),
  );
}

// ── Top commands ──────────────────────────────────────────────

export interface CommandCount {
  command: string;
  count: number;
  lastUsed: number;
}

export function getTopCommands(entries: HistoryEntry[], n: number = 10): CommandCount[] {
  const counts = new Map<string, { count: number; lastUsed: number }>();
  for (const e of entries) {
    const existing = counts.get(e.command);
    if (existing) {
      existing.count += 1;
      existing.lastUsed = Math.max(existing.lastUsed, e.executedAt);
    } else {
      counts.set(e.command, { count: 1, lastUsed: e.executedAt });
    }
  }
  return [...counts.entries()]
    .map(([command, { count, lastUsed }]) => ({ command, count, lastUsed }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}

// ── Prune old entries ─────────────────────────────────────────

export function pruneHistory(entries: HistoryEntry[], maxAge: number = 90 * 24 * 60 * 60 * 1000): HistoryEntry[] {
  const cutoff = Date.now() - maxAge;
  const pruned = entries.filter((e) => e.executedAt > cutoff);
  if (pruned.length < entries.length) {
    saveHistory(pruned);
  }
  return pruned;
}

// ── Pinned Commands ──────────────────────────────────────────

export interface PinnedCommand {
  id: string;
  command: string;
  createdAt: number;
}

const PINNED_KEY = "smarterm-pinned-commands";

export function loadPinnedCommands(): PinnedCommand[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePinnedCommands(pinned: PinnedCommand[]): void {
  localStorage.setItem(PINNED_KEY, JSON.stringify(pinned));
}

export function addPinnedCommand(pinned: PinnedCommand[], command: string): PinnedCommand[] {
  if (pinned.some((p) => p.command === command)) return pinned;
  const updated = [...pinned, {
    id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    command,
    createdAt: Date.now(),
  }];
  savePinnedCommands(updated);
  return updated;
}

export function removePinnedCommand(pinned: PinnedCommand[], id: string): PinnedCommand[] {
  const updated = pinned.filter((p) => p.id !== id);
  savePinnedCommands(updated);
  return updated;
}

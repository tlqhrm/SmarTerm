import { useEffect, useMemo, useRef, useState } from "react";
import type { MessageKey } from "../lib/i18n";
import { useI18n } from "../lib/i18n";
import type { CatppuccinPalette } from "../lib/theme";
import type { SSHConnection } from "../lib/ssh";
import { buildSSHCommand } from "../lib/ssh";
import type { SessionBookmark } from "../lib/bookmarks";
import type { HistoryEntry } from "../lib/history";
import { searchHistory, getTopCommands } from "../lib/history";

export type SidebarSection = "ssh" | "bookmarks" | "history";

interface SidebarProps {
  isOpen: boolean;
  isFocused: boolean;
  onFocusChange: (focused: boolean) => void;
  activeSection: SidebarSection;
  onSectionChange: (section: SidebarSection) => void;
  onClose: () => void;
  palette: CatppuccinPalette;
  // SSH
  sshConnections: SSHConnection[];
  onSSHConnect: (command: string) => void;
  onSSHDelete: (id: string) => void;
  // Bookmarks
  bookmarks: SessionBookmark[];
  onBookmarkRestore: (id: string) => void;
  onBookmarkDelete: (id: string) => void;
  onBookmarkOverwrite: (id: string) => void;
  // History
  historyEntries: HistoryEntry[];
  onHistoryPaste: (command: string) => void;
  onHistoryClear: () => void;
}

const SECTIONS: { key: SidebarSection; labelKey: MessageKey; icon: string }[] = [
  { key: "ssh", labelKey: "sidebar.ssh", icon: "\u{2387}" },
  { key: "bookmarks", labelKey: "sidebar.bookmarks", icon: "\u2606" },
  { key: "history", labelKey: "sidebar.history", icon: "\u29D6" },
];

const SECTION_ORDER: SidebarSection[] = ["ssh", "bookmarks", "history"];

export default function Sidebar({
  isOpen, isFocused, onFocusChange, activeSection, onSectionChange, onClose, palette,
  sshConnections, onSSHConnect, onSSHDelete,
  bookmarks, onBookmarkRestore, onBookmarkDelete, onBookmarkOverwrite,
  historyEntries, onHistoryPaste, onHistoryClear,
}: SidebarProps) {
  const { messages } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);

  // ── Keyboard selection state ──────────────────────────────────
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyView, setHistoryView] = useState<"recent" | "top">("recent");

  // Flatten SSH connections in display order (grouped)
  const sshFlat = useMemo(() => {
    const groups = new Map<string, SSHConnection[]>();
    for (const conn of sshConnections) {
      const list = groups.get(conn.group) || [];
      list.push(conn);
      groups.set(conn.group, list);
    }
    return [...groups.values()].flat();
  }, [sshConnections]);

  // History visible items
  const historyItems = useMemo(() => {
    if (historyView === "top") {
      return getTopCommands(historyEntries, 20).map((tc) => ({ command: tc.command, id: tc.command }));
    }
    const filtered = historyQuery ? searchHistory(historyEntries, historyQuery) : historyEntries;
    return filtered.slice(0, 200).map((e) => ({ command: e.command, id: e.id }));
  }, [historyEntries, historyView, historyQuery]);

  // Item count for current section
  const itemCount = activeSection === "ssh" ? sshFlat.length
    : activeSection === "bookmarks" ? bookmarks.length
    : historyItems.length;

  // Reset selection on section change or query change
  useEffect(() => setSelectedIndex(0), [activeSection, historyQuery, historyView]);

  // Tab key cycles sections, Escape closes, ↑↓ navigates, Enter activates
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      // Escape always works to close sidebar
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      // Other keys only work when sidebar is focused
      if (!isFocused) return;
      if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        const idx = SECTION_ORDER.indexOf(activeSection);
        const next = e.shiftKey
          ? (idx - 1 + SECTION_ORDER.length) % SECTION_ORDER.length
          : (idx + 1) % SECTION_ORDER.length;
        onSectionChange(SECTION_ORDER[next]);
      } else if (e.key === "ArrowDown" && itemCount > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((i) => Math.min(i + 1, itemCount - 1));
      } else if (e.key === "ArrowUp" && itemCount > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter" && itemCount > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((cur) => {
          if (activeSection === "ssh" && cur < sshFlat.length) {
            onSSHConnect(buildSSHCommand(sshFlat[cur]) + "\r");
          } else if (activeSection === "bookmarks" && cur < bookmarks.length) {
            onBookmarkRestore(bookmarks[cur].id);
          } else if (activeSection === "history" && cur < historyItems.length) {
            onHistoryPaste(historyItems[cur].command);
          }
          return cur;
        });
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [isOpen, isFocused, activeSection, onSectionChange, onClose, itemCount, sshFlat, bookmarks, historyItems, onSSHConnect, onBookmarkRestore, onHistoryPaste]);

  // Auto-focus sidebar when focused
  useEffect(() => {
    if (isOpen && isFocused && panelRef.current) {
      panelRef.current.focus();
    }
  }, [isOpen, isFocused]);

  // Click outside → defocus sidebar (don't close, just lose focus)
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        if (isFocused) onFocusChange(false);
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handler);
    }, 100);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handler);
    };
  }, [isOpen, isFocused, onFocusChange]);

  if (!isOpen) return null;

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      onMouseDown={() => { if (!isFocused) onFocusChange(true); }}
      style={{
        position: "absolute",
        right: 0,
        top: 0,
        width: 280,
        height: "100%",
        background: `color-mix(in srgb, ${palette.mantle} 85%, transparent)`,
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderLeft: `1px solid ${palette.surface0}`,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        zIndex: 100,
        boxShadow: `-4px 0 16px rgba(0,0,0,0.2)`,
        outline: "none",
      }}
    >
      {/* Section tabs */}
      <div style={{ display: "flex", borderBottom: `1px solid ${palette.surface0}` }}>
        {SECTIONS.map((s) => {
          const active = activeSection === s.key;
          return (
            <button
              key={s.key}
              onClick={() => onSectionChange(s.key)}
              style={{
                flex: 1,
                padding: "8px 4px",
                background: active ? palette.surface0 : "transparent",
                color: active ? palette.text : palette.subtext0,
                border: "none",
                borderBottom: `2px solid ${active ? palette.blue : "transparent"}`,
                cursor: "pointer",
                fontSize: 12,
                fontWeight: active ? 600 : 400,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
              }}
            >
              <span style={{ fontSize: 16 }}>{s.icon}</span>
              <span>{messages[s.labelKey]}</span>
            </button>
          );
        })}
      </div>

      {/* Content area */}
      <div
        className="sidebar-scroll"
        style={{ flex: 1, overflow: "auto", padding: 12, color: palette.subtext0, fontSize: 13 }}
      >
        {activeSection === "ssh" && (
          <SSHPanel
            connections={sshConnections}
            palette={palette}
            onConnect={onSSHConnect}
            onDelete={onSSHDelete}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
          />
        )}
        {activeSection === "bookmarks" && (
          <BookmarksPanel
            bookmarks={bookmarks}
            palette={palette}
            onRestore={onBookmarkRestore}
            onDelete={onBookmarkDelete}
            onOverwrite={onBookmarkOverwrite}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
          />
        )}
        {activeSection === "history" && (
          <HistoryPanel
            entries={historyEntries}
            palette={palette}
            onPaste={onHistoryPaste}
            onClear={onHistoryClear}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
            query={historyQuery}
            onQueryChange={setHistoryQuery}
            view={historyView}
            onViewChange={setHistoryView}
          />
        )}
      </div>
    </div>
  );
}

// ── SSH Panel ────────────────────────────────────────────────

function SSHPanel({
  connections, palette, onConnect, onDelete, selectedIndex, onSelect,
}: {
  connections: SSHConnection[];
  palette: CatppuccinPalette;
  onConnect: (command: string) => void;
  onDelete: (id: string) => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  // Scroll selected into view
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  if (connections.length === 0) {
    return <EmptyState message={messages["sidebar.empty.ssh"]} />;
  }

  // Group connections
  const groups = new Map<string, SSHConnection[]>();
  for (const conn of connections) {
    const list = groups.get(conn.group) || [];
    list.push(conn);
    groups.set(conn.group, list);
  }

  let flatIdx = 0;

  return (
    <div ref={listRef} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {[...groups.entries()].map(([groupName, conns]) => (
        <div key={groupName}>
          <div style={{
            fontSize: 11,
            fontWeight: 600,
            color: palette.overlay1,
            textTransform: "uppercase",
            letterSpacing: 0.5,
            marginBottom: 4,
            padding: "0 4px",
          }}>
            {groupName}
          </div>
          {conns.map((conn) => {
            const idx = flatIdx++;
            const label = conn.username ? `${conn.username}@${conn.host}` : conn.host;
            const portLabel = conn.port !== 22 ? `:${conn.port}` : "";
            const isSelected = selectedIndex === idx;
            return (
              <div
                key={conn.id}
                data-idx={idx}
                onMouseEnter={() => onSelect(idx)}
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  background: isSelected ? palette.surface0 : "transparent",
                  borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
                onClick={() => onConnect(buildSSHCommand(conn) + "\r")}
              >
                <div>
                  <div style={{ color: palette.text, fontWeight: 500 }}>{conn.name}</div>
                  <div style={{ fontSize: 11, color: palette.subtext0, marginTop: 1 }}>
                    {label}{portLabel}
                    {conn.lastConnected && (
                      <span style={{ marginLeft: 8, opacity: 0.7 }}>
                        {messages["ssh.lastConnected"].replace("{time}", formatTime(conn.lastConnected))}
                      </span>
                    )}
                  </div>
                </div>
                {isSelected && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onDelete(conn.id); }}
                    title={messages["ssh.delete"]}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: palette.red,
                      cursor: "pointer",
                      fontSize: 14,
                      padding: "2px 4px",
                      lineHeight: 1,
                    }}
                  >
                    {"\u2715"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  return `${diffD}d`;
}

// ── Bookmarks Panel ──────────────────────────────────────────

function BookmarksPanel({
  bookmarks, palette, onRestore, onDelete, onOverwrite, selectedIndex, onSelect,
}: {
  bookmarks: SessionBookmark[];
  palette: CatppuccinPalette;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
  onOverwrite: (id: string) => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  if (bookmarks.length === 0) {
    return <EmptyState message={messages["sidebar.empty.bookmarks"]} />;
  }

  return (
    <div ref={listRef} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {bookmarks.map((bm, i) => {
        const isSelected = selectedIndex === i;
        return (
          <div
            key={bm.id}
            data-idx={i}
            onMouseEnter={() => onSelect(i)}
            style={{
              padding: "6px 8px",
              borderRadius: 4,
              background: isSelected ? palette.surface0 : "transparent",
              borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
              cursor: "pointer",
            }}
            onClick={() => onRestore(bm.id)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ color: palette.text, fontWeight: 500 }}>{bm.name}</div>
              {isSelected && (
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    onClick={(e) => { e.stopPropagation(); onOverwrite(bm.id); }}
                    title={messages["bookmark.overwrite"]}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: palette.yellow,
                      cursor: "pointer",
                      fontSize: 12,
                      padding: "2px 4px",
                      lineHeight: 1,
                    }}
                  >
                    {"\u21BB"}
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); onDelete(bm.id); }}
                    title={messages["bookmark.delete"]}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: palette.red,
                      cursor: "pointer",
                      fontSize: 12,
                      padding: "2px 4px",
                      lineHeight: 1,
                    }}
                  >
                    {"\u2715"}
                  </button>
                </div>
              )}
            </div>
            <div style={{ fontSize: 11, color: palette.subtext0, marginTop: 2 }}>
              {messages["bookmark.tabs"].replace("{n}", String(bm.snapshot.tabs.length))}
              <span style={{ marginLeft: 8, opacity: 0.7 }}>
                {messages["bookmark.created"].replace("{time}", formatTime(bm.createdAt))}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── History Panel ─────────────────────────────────────────────

function HistoryPanel({
  entries, palette, onPaste, onClear,
  selectedIndex, onSelect,
  query, onQueryChange,
  view, onViewChange,
}: {
  entries: HistoryEntry[];
  palette: CatppuccinPalette;
  onPaste: (command: string) => void;
  onClear: () => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
  query: string;
  onQueryChange: (q: string) => void;
  view: "recent" | "top";
  onViewChange: (v: "recent" | "top") => void;
}) {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  if (entries.length === 0) {
    return <EmptyState message={messages["sidebar.empty.history"]} />;
  }

  const filtered = query ? searchHistory(entries, query) : entries;
  const recentItems = filtered.slice(0, 200);
  const topCommands = view === "top" ? getTopCommands(entries, 20) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      {/* Search */}
      <input
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder={messages["search.placeholder"]}
        style={{
          background: palette.surface0,
          border: `1px solid ${palette.surface1}`,
          borderRadius: 4,
          padding: "6px 8px",
          color: palette.text,
          fontSize: 12,
          outline: "none",
          width: "100%",
          boxSizing: "border-box",
        }}
        onFocus={(e) => { e.target.style.borderColor = palette.blue; }}
        onBlur={(e) => { e.target.style.borderColor = palette.surface1; }}
      />

      {/* View toggle */}
      <div style={{ display: "flex", gap: 4 }}>
        <button
          onClick={() => onViewChange("recent")}
          style={{
            flex: 1,
            padding: "4px 8px",
            fontSize: 11,
            fontWeight: view === "recent" ? 600 : 400,
            background: view === "recent" ? palette.surface0 : "transparent",
            color: view === "recent" ? palette.text : palette.subtext0,
            border: `1px solid ${view === "recent" ? palette.blue : palette.surface1}`,
            borderRadius: 4,
            cursor: "pointer",
          }}
        >
          {messages["history.recent"]}
        </button>
        <button
          onClick={() => onViewChange("top")}
          style={{
            flex: 1,
            padding: "4px 8px",
            fontSize: 11,
            fontWeight: view === "top" ? 600 : 400,
            background: view === "top" ? palette.surface0 : "transparent",
            color: view === "top" ? palette.text : palette.subtext0,
            border: `1px solid ${view === "top" ? palette.blue : palette.surface1}`,
            borderRadius: 4,
            cursor: "pointer",
          }}
        >
          {messages["history.top"]}
        </button>
        <button
          onClick={onClear}
          title={messages["history.clear"]}
          style={{
            padding: "4px 8px",
            fontSize: 11,
            background: "transparent",
            color: palette.red,
            border: `1px solid ${palette.surface1}`,
            borderRadius: 4,
            cursor: "pointer",
          }}
        >
          {"\u2715"}
        </button>
      </div>

      {/* List */}
      <div ref={listRef} style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
        {view === "recent" ? (
          recentItems.length === 0 ? (
            <div style={{ opacity: 0.5, textAlign: "center", marginTop: 20 }}>
              {messages["search.noResults"]}
            </div>
          ) : (
            recentItems.map((entry, i) => {
              const isSelected = selectedIndex === i;
              return (
                <div
                  key={entry.id}
                  data-idx={i}
                  onMouseEnter={() => onSelect(i)}
                  onClick={() => onPaste(entry.command)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 4,
                    background: isSelected ? palette.surface0 : "transparent",
                    borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                    cursor: "pointer",
                  }}
                >
                  <div style={{
                    color: palette.text,
                    fontSize: 12,
                    fontFamily: "monospace",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}>
                    {entry.command}
                  </div>
                  <div style={{ fontSize: 10, color: palette.overlay0, marginTop: 1, display: "flex", gap: 8 }}>
                    <span>{formatTime(entry.executedAt)}</span>
                    {entry.cwd && (
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {entry.cwd.replace(/^\/Users\/[^/]+/, "~")}
                      </span>
                    )}
                    {entry.sshHost && (
                      <span style={{ color: palette.green }}>{entry.sshHost}</span>
                    )}
                  </div>
                </div>
              );
            })
          )
        ) : (
          topCommands.map((tc, i) => {
            const isSelected = selectedIndex === i;
            return (
              <div
                key={tc.command}
                data-idx={i}
                onClick={() => onPaste(tc.command)}
                onMouseEnter={() => onSelect(i)}
                style={{
                  padding: "4px 8px",
                  borderRadius: 4,
                  background: isSelected ? palette.surface0 : "transparent",
                  borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: palette.overlay1,
                  minWidth: 24,
                  textAlign: "right",
                }}>
                  {tc.count}x
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    color: palette.text,
                    fontSize: 12,
                    fontFamily: "monospace",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}>
                    {tc.command}
                  </div>
                  <div style={{ fontSize: 10, color: palette.overlay0, marginTop: 1 }}>
                    {messages["history.lastUsed"].replace("{time}", formatTime(tc.lastUsed))}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        opacity: 0.6,
        textAlign: "center",
      }}
    >
      {message}
    </div>
  );
}

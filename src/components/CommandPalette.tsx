import { useEffect, useMemo, useRef, useState } from "react";
import type { CatppuccinPalette } from "../lib/theme";
import type { HistoryEntry } from "../lib/history";
import type { SSHConnection } from "../lib/ssh";
import { DEFAULT_KEYBINDINGS, type Action } from "../lib/keybindings";
import { useI18n } from "../lib/i18n";

export interface PaletteItem {
  id: string;
  label: string;
  category: "action" | "command" | "ssh";
  shortcut?: string;
  onExecute: () => void;
}

interface CommandPaletteProps {
  palette: CatppuccinPalette;
  entries: HistoryEntry[];
  sshConnections: SSHConnection[];
  onAction: (action: Action) => void;
  onPasteCommand: (command: string) => void;
  onSSHConnect: (command: string, conn?: SSHConnection) => void;
  onClose: () => void;
}

function formatShortcut(b: typeof DEFAULT_KEYBINDINGS[number]): string {
  const parts: string[] = [];
  if (b.meta) parts.push("\u2318");
  if (b.ctrl) parts.push("\u2303");
  if (b.alt) parts.push("\u2325");
  if (b.shift) parts.push("\u21E7");
  parts.push(b.key.toUpperCase());
  return parts.join("");
}

function fuzzyMatch(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  // Substring match
  if (lower.includes(q)) return true;
  // Word boundary match
  let qi = 0;
  for (let i = 0; i < lower.length && qi < q.length; i++) {
    if (lower[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

const CATEGORY_COLORS: Record<PaletteItem["category"], (p: CatppuccinPalette) => string> = {
  action: (p) => p.blue,
  command: (p) => p.green,
  ssh: (p) => p.peach,
};

export default function CommandPalette({
  palette,
  entries,
  sshConnections,
  onAction,
  onPasteCommand,
  onSSHConnect,
  onClose,
}: CommandPaletteProps) {
  const { messages } = useI18n();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Build items: actions + recent commands + SSH connections
  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    // Keybinding actions (skip command-palette itself and tab-N shortcuts)
    for (const b of DEFAULT_KEYBINDINGS) {
      if (b.action === "command-palette") continue;
      if (/^tab-\d$/.test(b.action)) continue;
      const label = messages[b.labelKey]
        ? (b.labelParams
            ? Object.entries(b.labelParams).reduce(
                (s, [k, v]) => s.replace(`{${k}}`, String(v)),
                messages[b.labelKey],
              )
            : messages[b.labelKey])
        : b.action;
      items.push({
        id: `action:${b.action}`,
        label,
        category: "action",
        shortcut: formatShortcut(b),
        onExecute: () => onAction(b.action),
      });
    }

    // Recent commands (deduplicated, max 20)
    const seen = new Set<string>();
    for (const entry of entries) {
      if (seen.has(entry.command)) continue;
      seen.add(entry.command);
      if (seen.size > 20) break;
      items.push({
        id: `cmd:${entry.id}`,
        label: entry.command,
        category: "command",
        onExecute: () => onPasteCommand(entry.command),
      });
    }

    // SSH connections
    for (const conn of sshConnections) {
      const cmd = conn.username
        ? `ssh ${conn.username}@${conn.host}${conn.port && conn.port !== 22 ? ` -p ${conn.port}` : ""}`
        : `ssh ${conn.host}${conn.port && conn.port !== 22 ? ` -p ${conn.port}` : ""}`;
      items.push({
        id: `ssh:${conn.id}`,
        label: `${conn.name} (${conn.host})`,
        category: "ssh",
        onExecute: () => onSSHConnect(cmd + "\r", conn),
      });
    }

    return items;
  }, [messages, entries, sshConnections, onAction, onPasteCommand, onSSHConnect]);

  const filtered = useMemo(() => {
    if (!query) return allItems;
    return allItems.filter((item) => fuzzyMatch(item.label, query));
  }, [allItems, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.children[selectedIndex] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        filtered[selectedIndex].onExecute();
        onClose();
      }
    }
  };

  const categoryLabel = (cat: PaletteItem["category"]) => {
    switch (cat) {
      case "action": return messages["palette.actions"];
      case "command": return messages["palette.recentCommands"];
      case "ssh": return "SSH";
    }
  };

  // Group by category for display
  let lastCategory: string | null = null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: 60,
        background: "rgba(0,0,0,0.35)",
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: 520,
          maxHeight: 440,
          background: palette.mantle,
          border: `1px solid ${palette.surface0}`,
          borderRadius: 8,
          boxShadow: "0 8px 32px rgba(0,0,0,0.35)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Search input */}
        <div style={{ padding: "12px 12px 8px" }}>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={messages["palette.placeholder"]}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "8px 12px",
              background: palette.surface0,
              border: `1px solid ${palette.blue}`,
              borderRadius: 6,
              color: palette.text,
              fontSize: 14,
              outline: "none",
              fontFamily: "inherit",
            }}
          />
        </div>

        {/* Results */}
        <div
          ref={listRef}
          className="thin-scroll"
          style={{
            flex: 1,
            overflow: "auto",
            padding: "0 8px 8px",
          }}
        >
          {filtered.length === 0 ? (
            <div style={{
              padding: 16,
              textAlign: "center",
              color: palette.subtext0,
              fontSize: 13,
            }}>
              {messages["search.noResults"]}
            </div>
          ) : (
            filtered.map((item, i) => {
              const showHeader = item.category !== lastCategory;
              lastCategory = item.category;
              return (
                <div key={item.id}>
                  {showHeader && (
                    <div style={{
                      padding: "8px 8px 4px",
                      fontSize: 10,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: 0.5,
                      color: CATEGORY_COLORS[item.category](palette),
                    }}>
                      {categoryLabel(item.category)}
                    </div>
                  )}
                  <div
                    onClick={() => { item.onExecute(); onClose(); }}
                    onMouseEnter={() => setSelectedIndex(i)}
                    style={{
                      padding: "6px 8px",
                      borderRadius: 4,
                      background: i === selectedIndex ? palette.surface0 : "transparent",
                      cursor: "pointer",
                      borderLeft: i === selectedIndex ? `2px solid ${palette.blue}` : "2px solid transparent",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span style={{
                      color: palette.text,
                      fontSize: 13,
                      fontFamily: item.category === "command" ? "monospace" : "inherit",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}>
                      {item.label}
                    </span>
                    {item.shortcut && (
                      <span style={{
                        fontSize: 11,
                        color: palette.overlay0,
                        background: palette.surface1,
                        padding: "1px 6px",
                        borderRadius: 3,
                        flexShrink: 0,
                        fontFamily: "system-ui",
                      }}>
                        {item.shortcut}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: "6px 12px",
          borderTop: `1px solid ${palette.surface0}`,
          fontSize: 10,
          color: palette.overlay0,
          display: "flex",
          gap: 12,
        }}>
          <span>↑↓ Navigate</span>
          <span>↵ Execute</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}

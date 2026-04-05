import { useEffect, useRef, useState } from "react";
import type { CatppuccinPalette } from "../lib/theme";
import type { HistoryEntry } from "../lib/history";
import { searchHistory } from "../lib/history";
import { useI18n } from "../lib/i18n";

interface CommandSearchProps {
  palette: CatppuccinPalette;
  entries: HistoryEntry[];
  onPaste: (command: string) => void;
  onClose: () => void;
}

export default function CommandSearch({ palette, entries, onPaste, onClose }: CommandSearchProps) {
  const { messages } = useI18n();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = query ? searchHistory(entries, query) : entries;
  const visible = results.slice(0, 50);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Scroll selected item into view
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
      setSelectedIndex((i) => Math.min(i + 1, visible.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (visible[selectedIndex]) {
        onPaste(visible[selectedIndex].command);
        onClose();
      }
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: 80,
        background: "rgba(0,0,0,0.3)",
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: 480,
          maxHeight: 400,
          background: palette.mantle,
          border: `1px solid ${palette.surface0}`,
          borderRadius: 8,
          boxShadow: "0 8px 32px rgba(0,0,0,0.3)",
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
            placeholder={messages["commands.searchPlaceholder"]}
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
              fontFamily: "monospace",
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
          {visible.length === 0 ? (
            <div style={{
              padding: 16,
              textAlign: "center",
              color: palette.subtext0,
              fontSize: 13,
            }}>
              {messages["search.noResults"]}
            </div>
          ) : (
            visible.map((entry, i) => (
              <div
                key={entry.id}
                onClick={() => { onPaste(entry.command); onClose(); }}
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  background: i === selectedIndex ? palette.surface0 : "transparent",
                  cursor: "pointer",
                  borderLeft: i === selectedIndex ? `2px solid ${palette.blue}` : "2px solid transparent",
                }}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <div style={{
                  color: palette.text,
                  fontSize: 13,
                  fontFamily: "monospace",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}>
                  {entry.command}
                </div>
                <div style={{ fontSize: 10, color: palette.overlay0, marginTop: 2, display: "flex", gap: 8 }}>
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
            ))
          )}
        </div>

        {/* Footer hint */}
        <div style={{
          padding: "6px 12px",
          borderTop: `1px solid ${palette.surface0}`,
          fontSize: 10,
          color: palette.overlay0,
          display: "flex",
          gap: 12,
        }}>
          <span>↑↓ Navigate</span>
          <span>↵ Paste</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}

function formatTime(ts: number): string {
  const diffMs = Date.now() - ts;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  return `${diffD}d`;
}

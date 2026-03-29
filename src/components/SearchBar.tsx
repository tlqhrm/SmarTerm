import { useEffect, useMemo, useRef, useState } from "react";
import type { SearchAddon } from "@xterm/addon-search";
import type { CatppuccinPalette } from "../lib/theme";
import { useI18n } from "../lib/i18n";

interface SearchBarProps {
  searchAddon: SearchAddon;
  palette: CatppuccinPalette;
  onClose: () => void;
}

export default function SearchBar({ searchAddon, palette, onClose }: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [hasResults, setHasResults] = useState(true);
  const [resultIndex, setResultIndex] = useState(-1);
  const [resultCount, setResultCount] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { messages } = useI18n();

  // xterm search addon has no foreground option — use solid surface colors
  // (guaranteed contrast with text) + colored borders for visual distinction
  const decorations = useMemo(() => ({
    matchBackground: palette.surface2,
    matchBorder: "transparent",
    matchOverviewRuler: `${palette.yellow}80`,
    activeMatchBackground: palette.overlay0,
    activeMatchBorder: palette.peach,
    activeMatchColorOverviewRuler: palette.peach,
  }), [palette]);

  useEffect(() => {
    inputRef.current?.focus();
    const dispose = searchAddon.onDidChangeResults((e) => {
      setResultIndex(e.resultIndex);
      setResultCount(e.resultCount);
      setHasResults(e.resultCount > 0);
    });
    return () => dispose.dispose();
  }, [searchAddon]);

  const doFind = (next: boolean) => {
    if (!query) return;
    const found = next
      ? searchAddon.findNext(query, { decorations })
      : searchAddon.findPrevious(query, { decorations });
    setHasResults(found);
  };

  const handleInput = (value: string) => {
    setQuery(value);
    if (!value) {
      searchAddon.clearDecorations();
      setHasResults(true);
      setResultIndex(-1);
      setResultCount(0);
      return;
    }
    const found = searchAddon.findNext(value, { incremental: true, decorations });
    setHasResults(found);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      searchAddon.clearDecorations();
      onClose();
    } else if (e.key === "Enter") {
      e.preventDefault();
      doFind(!e.shiftKey);
    }
  };

  const noResults = query.length > 0 && !hasResults;

  const counterText =
    query && resultCount > 0
      ? `${resultIndex + 1} / ${resultCount}`
      : null;

  return (
    <div
      style={{
        position: "absolute",
        top: 4,
        right: 12,
        zIndex: 300,
        display: "flex",
        alignItems: "center",
        gap: 4,
        background: palette.surface0,
        border: `1px solid ${palette.surface2}`,
        borderRadius: 6,
        padding: "4px 8px",
        boxShadow: `0 2px 8px ${palette.crust}80`,
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        placeholder={messages["search.placeholder"]}
        onChange={(e) => handleInput(e.target.value)}
        onKeyDown={handleKeyDown}
        style={{
          width: 180,
          padding: "3px 6px",
          fontSize: 13,
          background: palette.base,
          color: palette.text,
          border: `1px solid ${noResults ? palette.red : palette.surface1}`,
          borderRadius: 4,
          outline: "none",
        }}
      />
      <span
        style={{
          fontSize: 11,
          color: noResults ? palette.red : palette.overlay1,
          whiteSpace: "nowrap",
          minWidth: 48,
          textAlign: "center",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {noResults ? messages["search.noResults"] : counterText ?? ""}
      </span>
      {/* Previous */}
      <button
        onClick={() => doFind(false)}
        title="Previous (Shift+Enter)"
        style={btnStyle(palette)}
      >
        ▲
      </button>
      {/* Next */}
      <button
        onClick={() => doFind(true)}
        title="Next (Enter)"
        style={btnStyle(palette)}
      >
        ▼
      </button>
      {/* Close */}
      <button
        onClick={() => { searchAddon.clearDecorations(); onClose(); }}
        title="Close (Esc)"
        style={btnStyle(palette)}
      >
        ✕
      </button>
    </div>
  );
}

function btnStyle(palette: CatppuccinPalette): React.CSSProperties {
  return {
    background: "transparent",
    border: "none",
    color: palette.subtext0,
    cursor: "pointer",
    fontSize: 12,
    padding: "2px 4px",
    borderRadius: 3,
    lineHeight: 1,
  };
}

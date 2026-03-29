import { useState, useEffect, useRef } from "react";
import type { CatppuccinPalette } from "../lib/theme";
import { useI18n } from "../lib/i18n";

interface BookmarkSaveDialogProps {
  palette: CatppuccinPalette;
  onSave: (name: string) => void;
  onCancel: () => void;
}

export default function BookmarkSaveDialog({ palette, onSave, onCancel }: BookmarkSaveDialogProps) {
  const { messages } = useI18n();
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 500,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.4)",
      }}
      onMouseDown={onCancel}
    >
      <div
        style={{
          background: palette.surface0,
          border: `1px solid ${palette.surface2}`,
          borderRadius: 8,
          padding: 20,
          width: 360,
          boxShadow: `0 8px 32px ${palette.crust}80`,
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ fontSize: 14, color: palette.text, fontWeight: 600, marginBottom: 16 }}>
          {messages["bookmark.saveTitle"]}
        </div>
        <label style={{ fontSize: 12, color: palette.subtext0, display: "block", marginBottom: 6 }}>
          {messages["bookmark.name"]}
        </label>
        <input
          ref={inputRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="My Workspace"
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim()) onSave(name.trim());
            else if (e.key === "Escape") onCancel();
          }}
          style={{
            width: "100%",
            padding: "6px 10px",
            fontSize: 13,
            background: palette.base,
            color: palette.text,
            border: `1px solid ${palette.surface1}`,
            borderRadius: 4,
            outline: "none",
            boxSizing: "border-box",
          }}
        />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
          <button
            onClick={onCancel}
            style={{
              background: "transparent",
              color: palette.subtext0,
              border: `1px solid ${palette.surface2}`,
              borderRadius: 4,
              padding: "6px 16px",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {messages["bookmark.cancel"]}
          </button>
          <button
            onClick={() => name.trim() && onSave(name.trim())}
            disabled={!name.trim()}
            style={{
              background: name.trim() ? palette.blue : palette.surface1,
              color: name.trim() ? palette.base : palette.overlay0,
              border: "none",
              borderRadius: 4,
              padding: "6px 16px",
              fontSize: 13,
              cursor: name.trim() ? "pointer" : "default",
              fontWeight: 600,
            }}
          >
            {messages["bookmark.save"]}
          </button>
        </div>
      </div>
    </div>
  );
}

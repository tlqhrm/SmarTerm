import { useEffect, useRef, useState } from "react";
import type { CatppuccinPalette } from "../lib/theme";
import type { Snippet } from "../lib/snippets";
import { extractVariables, expandTemplate } from "../lib/snippets";
import { useI18n } from "../lib/i18n";

interface SnippetDialogProps {
  palette: CatppuccinPalette;
  /** If provided, we're filling variables for an existing snippet. Otherwise creating new. */
  snippet?: Snippet;
  onSave: (name: string, template: string) => void;
  onPaste: (expanded: string) => void;
  onCancel: () => void;
}

export default function SnippetDialog({ palette, snippet, onSave, onPaste, onCancel }: SnippetDialogProps) {
  const { messages } = useI18n();
  const isEditMode = !snippet;
  const [name, setName] = useState(snippet?.name ?? "");
  const [template, setTemplate] = useState(snippet?.template ?? "");
  const [values, setValues] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const variables = extractVariables(snippet?.template ?? template);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isEditMode) {
      if (name.trim() && template.trim()) {
        onSave(name.trim(), template.trim());
      }
    } else {
      const expanded = expandTemplate(snippet!.template, values);
      onPaste(expanded);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.35)",
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: 440,
          background: palette.mantle,
          border: `1px solid ${palette.surface0}`,
          borderRadius: 8,
          boxShadow: "0 8px 32px rgba(0,0,0,0.3)",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 600, color: palette.text }}>
          {isEditMode ? messages["snippets.new"] : snippet!.name}
        </div>

        {isEditMode && (
          <>
            <input
              ref={inputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={messages["snippets.name"]}
              style={{
                padding: "6px 10px",
                background: palette.surface0,
                border: `1px solid ${palette.surface1}`,
                borderRadius: 4,
                color: palette.text,
                fontSize: 13,
                outline: "none",
              }}
            />
            <textarea
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              placeholder={messages["snippets.template"] + " — e.g. ssh {{user}}@{{host}}"}
              rows={3}
              style={{
                padding: "6px 10px",
                background: palette.surface0,
                border: `1px solid ${palette.surface1}`,
                borderRadius: 4,
                color: palette.text,
                fontSize: 13,
                fontFamily: "monospace",
                outline: "none",
                resize: "vertical",
              }}
            />
          </>
        )}

        {!isEditMode && (
          <div style={{
            padding: "6px 10px",
            background: palette.surface0,
            borderRadius: 4,
            fontFamily: "monospace",
            fontSize: 12,
            color: palette.subtext0,
            whiteSpace: "pre-wrap",
          }}>
            {snippet!.template}
          </div>
        )}

        {/* Variable inputs (fill mode) */}
        {!isEditMode && variables.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 11, color: palette.overlay0, fontWeight: 600 }}>
              {messages["snippets.variables"]}
            </div>
            {variables.map((v) => (
              <div key={v} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 12, color: palette.blue, minWidth: 60, fontFamily: "monospace" }}>
                  {v}
                </span>
                <input
                  ref={v === variables[0] ? inputRef : undefined}
                  type="text"
                  value={values[v] ?? ""}
                  onChange={(e) => setValues((prev) => ({ ...prev, [v]: e.target.value }))}
                  style={{
                    flex: 1,
                    padding: "4px 8px",
                    background: palette.surface0,
                    border: `1px solid ${palette.surface1}`,
                    borderRadius: 4,
                    color: palette.text,
                    fontSize: 12,
                    fontFamily: "monospace",
                    outline: "none",
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {/* Preview (fill mode) */}
        {!isEditMode && variables.length > 0 && (
          <div style={{
            padding: "6px 10px",
            background: palette.base,
            borderRadius: 4,
            fontFamily: "monospace",
            fontSize: 12,
            color: palette.text,
            whiteSpace: "pre-wrap",
          }}>
            {expandTemplate(snippet!.template, values)}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              padding: "6px 16px",
              background: palette.surface0,
              color: palette.text,
              border: "none",
              borderRadius: 4,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {messages["bookmark.cancel"]}
          </button>
          <button
            type="submit"
            style={{
              padding: "6px 16px",
              background: palette.blue,
              color: palette.base,
              border: "none",
              borderRadius: 4,
              fontSize: 12,
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            {isEditMode ? messages["bookmark.save"] : messages["snippets.paste"]}
          </button>
        </div>
      </form>
    </div>
  );
}

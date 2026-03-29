import { useState, useEffect } from "react";
import type { ParsedSSH } from "../lib/ssh";
import type { CatppuccinPalette } from "../lib/theme";
import { useI18n } from "../lib/i18n";

interface SSHToastProps {
  parsed: ParsedSSH;
  palette: CatppuccinPalette;
  onSave: (parsed: ParsedSSH, name: string, group: string) => void;
  onDismiss: () => void;
  onNeverAsk: () => void;
}

export default function SSHToast({ parsed, palette, onSave, onDismiss, onNeverAsk }: SSHToastProps) {
  const { messages } = useI18n();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState(
    `${parsed.username ? parsed.username + "@" : ""}${parsed.host}`,
  );
  const [group, setGroup] = useState("Default");

  // Auto-dismiss after 8 seconds (unless form is open)
  useEffect(() => {
    if (showForm) return;
    const timer = setTimeout(onDismiss, 8000);
    return () => clearTimeout(timer);
  }, [showForm, onDismiss]);

  const label = parsed.username ? `${parsed.username}@${parsed.host}` : parsed.host;
  const portSuffix = parsed.port !== 22 ? `:${parsed.port}` : "";

  if (showForm) {
    return (
      <div
        style={{
          position: "absolute",
          top: 8,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 400,
          background: palette.surface0,
          border: `1px solid ${palette.surface2}`,
          borderRadius: 8,
          padding: 16,
          boxShadow: `0 4px 16px ${palette.crust}80`,
          width: 320,
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ fontSize: 13, color: palette.text, marginBottom: 12, fontWeight: 600 }}>
          {messages["ssh.saveTitle"]}
        </div>
        <label style={{ fontSize: 12, color: palette.subtext0, display: "block", marginBottom: 4 }}>
          {messages["ssh.name"]}
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter") onSave(parsed, name, group);
            else if (e.key === "Escape") onDismiss();
          }}
          style={inputStyle(palette)}
        />
        <label style={{ fontSize: 12, color: palette.subtext0, display: "block", marginBottom: 4, marginTop: 8 }}>
          {messages["ssh.group"]}
        </label>
        <input
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSave(parsed, name, group);
            else if (e.key === "Escape") onDismiss();
          }}
          style={inputStyle(palette)}
        />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
          <button onClick={onDismiss} style={secondaryBtn(palette)}>{messages["ssh.dismiss"]}</button>
          <button onClick={() => onSave(parsed, name, group)} style={primaryBtn(palette)}>{messages["ssh.save"]}</button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: "absolute",
        top: 8,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 400,
        background: palette.surface0,
        border: `1px solid ${palette.surface2}`,
        borderRadius: 8,
        padding: "8px 16px",
        boxShadow: `0 4px 16px ${palette.crust}80`,
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontSize: 13,
        color: palette.text,
        whiteSpace: "nowrap",
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span>{messages["ssh.detected"].replace("{host}", label + portSuffix)}</span>
      <button onClick={() => setShowForm(true)} style={primaryBtn(palette)}>{messages["ssh.save"]}</button>
      <button onClick={onDismiss} style={secondaryBtn(palette)}>{messages["ssh.dismiss"]}</button>
      <button onClick={onNeverAsk} style={{ ...secondaryBtn(palette), fontSize: 11, opacity: 0.7 }}>
        {messages["ssh.neverAsk"]}
      </button>
    </div>
  );
}

function inputStyle(palette: CatppuccinPalette): React.CSSProperties {
  return {
    width: "100%",
    padding: "4px 8px",
    fontSize: 13,
    background: palette.base,
    color: palette.text,
    border: `1px solid ${palette.surface1}`,
    borderRadius: 4,
    outline: "none",
    boxSizing: "border-box",
  };
}

function primaryBtn(palette: CatppuccinPalette): React.CSSProperties {
  return {
    background: palette.blue,
    color: palette.base,
    border: "none",
    borderRadius: 4,
    padding: "4px 12px",
    fontSize: 12,
    cursor: "pointer",
    fontWeight: 600,
  };
}

function secondaryBtn(palette: CatppuccinPalette): React.CSSProperties {
  return {
    background: "transparent",
    color: palette.subtext0,
    border: `1px solid ${palette.surface2}`,
    borderRadius: 4,
    padding: "4px 12px",
    fontSize: 12,
    cursor: "pointer",
  };
}

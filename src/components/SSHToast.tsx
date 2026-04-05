import { useState } from "react";
import type { ParsedSSH } from "../lib/ssh";
import type { CatppuccinPalette } from "../lib/theme";
import { useI18n } from "../lib/i18n";

interface SSHToastProps {
  parsed: ParsedSSH;
  password?: string;
  palette: CatppuccinPalette;
  onSave: (parsed: ParsedSSH, name: string, group: string, savePassword?: string) => void;
  onDismiss: () => void;
  onNeverAsk: () => void;
}

export default function SSHToast({ parsed, password, palette, onSave, onDismiss, onNeverAsk }: SSHToastProps) {
  const { messages } = useI18n();
  const [name, setName] = useState(
    `${parsed.username ? parsed.username + "@" : ""}${parsed.host}`,
  );
  const [group, setGroup] = useState("Default");
  const [savePasswordChecked, setSavePasswordChecked] = useState(!!password);

  const label = parsed.username ? `${parsed.username}@${parsed.host}` : parsed.host;
  const portSuffix = parsed.port !== 22 ? `:${parsed.port}` : "";

  const handleSave = () => {
    onSave(parsed, name, group, savePasswordChecked ? password : undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSave();
    else if (e.key === "Escape") onDismiss();
  };

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 399,
        background: `${palette.crust}60`,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: 48,
      }}
      onMouseDown={onDismiss}
    >
      <div
        style={{
          zIndex: 400,
          background: palette.surface0,
          border: `1px solid ${palette.surface2}`,
          borderRadius: 12,
          padding: 0,
          boxShadow: `0 8px 32px ${palette.crust}90`,
          width: 360,
          overflow: "hidden",
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{
          padding: "16px 20px 12px",
          borderBottom: `1px solid ${palette.surface1}40`,
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}>
          <div style={{
            width: 32, height: 32, borderRadius: 8,
            background: `${palette.green}18`,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 16,
          }}>
            <span style={{ color: palette.green }}>&#x2713;</span>
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600, color: palette.text }}>
              {messages["ssh.saveTitle"]}
            </div>
            <div style={{ fontSize: 11, color: palette.subtext0, marginTop: 2 }}>
              {label}{portSuffix}
            </div>
          </div>
        </div>

        {/* Form */}
        <div style={{ padding: "16px 20px" }}>
          <div style={{ marginBottom: 12 }}>
            <label style={labelStyle(palette)}>{messages["ssh.name"]}</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onKeyDown={handleKeyDown}
              placeholder={label}
              style={inputStyle(palette)}
            />
          </div>

          <div style={{ marginBottom: password ? 12 : 0 }}>
            <label style={labelStyle(palette)}>{messages["ssh.group"]}</label>
            <input
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Default"
              style={inputStyle(palette)}
            />
          </div>

          {password && (
            <label style={{
              display: "flex", alignItems: "center", gap: 8,
              fontSize: 12, color: palette.subtext0, cursor: "pointer",
              padding: "8px 0 0",
            }}>
              <input
                type="checkbox"
                checked={savePasswordChecked}
                onChange={(e) => setSavePasswordChecked(e.target.checked)}
                style={{ accentColor: palette.blue, width: 14, height: 14 }}
              />
              {messages["ssh.savePassword"]}
            </label>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: "12px 20px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}>
          <button
            onClick={onNeverAsk}
            style={{
              background: "transparent",
              color: palette.surface2,
              border: "none",
              fontSize: 11,
              cursor: "pointer",
              padding: "4px 0",
            }}
            onMouseEnter={(e) => { (e.target as HTMLElement).style.color = palette.subtext0; }}
            onMouseLeave={(e) => { (e.target as HTMLElement).style.color = palette.surface2; }}
          >
            {messages["ssh.neverAsk"]}
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onDismiss} style={secondaryBtn(palette)}>
              {messages["ssh.dismiss"]}
            </button>
            <button onClick={handleSave} style={primaryBtn(palette)}>
              {messages["ssh.save"]}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function labelStyle(palette: CatppuccinPalette): React.CSSProperties {
  return {
    fontSize: 11,
    fontWeight: 500,
    color: palette.subtext0,
    display: "block",
    marginBottom: 4,
    letterSpacing: 0.2,
  };
}

function inputStyle(palette: CatppuccinPalette): React.CSSProperties {
  return {
    width: "100%",
    padding: "8px 10px",
    fontSize: 13,
    background: palette.base,
    color: palette.text,
    border: `1px solid ${palette.surface1}`,
    borderRadius: 6,
    outline: "none",
    boxSizing: "border-box",
    transition: "border-color 0.15s",
  };
}

function primaryBtn(palette: CatppuccinPalette): React.CSSProperties {
  return {
    background: palette.blue,
    color: palette.base,
    border: "none",
    borderRadius: 6,
    padding: "7px 16px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  };
}

function secondaryBtn(palette: CatppuccinPalette): React.CSSProperties {
  return {
    background: "transparent",
    color: palette.subtext0,
    border: `1px solid ${palette.surface2}`,
    borderRadius: 6,
    padding: "7px 16px",
    fontSize: 12,
    cursor: "pointer",
  };
}

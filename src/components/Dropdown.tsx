import { useState, useRef, useEffect } from "react";
import type { CatppuccinPalette } from "../lib/theme";

export interface DropdownOption {
  value: string;
  label: string;
  icon?: string;
}

interface DropdownProps {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  palette: CatppuccinPalette;
  placeholder?: string;
  style?: React.CSSProperties;
}

export default function Dropdown({ value, options, onChange, palette, placeholder, style }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative", ...style }}>
      {/* Trigger */}
      <div
        onClick={() => setOpen(!open)}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 10px",
          borderRadius: 6,
          border: `1px solid ${open ? palette.blue : palette.surface1}`,
          background: palette.mantle,
          color: palette.text,
          fontSize: 12,
          cursor: "pointer",
          transition: "border-color 0.15s",
          boxSizing: "border-box",
          width: "100%",
        }}
      >
        <span style={{
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          color: selected ? palette.text : palette.subtext0,
          display: "flex", alignItems: "center", gap: 5,
        }}>
          {selected?.icon && <span style={{ fontSize: 11 }}>{selected.icon}</span>}
          {selected?.label ?? placeholder ?? ""}
        </span>
        <span style={{
          fontSize: 8, opacity: 0.45, marginLeft: 6, flexShrink: 0,
          transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s",
        }}>▼</span>
      </div>

      {/* Panel */}
      {open && (
        <div style={{
          position: "absolute",
          top: "calc(100% + 3px)",
          left: 0,
          right: 0,
          zIndex: 50,
          borderRadius: 6,
          border: `1px solid ${palette.surface1}`,
          background: palette.surface0,
          boxShadow: `0 6px 20px ${palette.crust}80`,
          overflow: "hidden",
          maxHeight: 180,
          overflowY: "auto",
        }} className="thin-scroll">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <div
                key={opt.value}
                onClick={() => { onChange(opt.value); setOpen(false); }}
                style={{
                  padding: "7px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  color: active ? palette.blue : palette.text,
                  background: active ? palette.blue + "12" : "transparent",
                  fontWeight: active ? 600 : 400,
                }}
                onMouseEnter={(e) => { if (!active) (e.currentTarget as HTMLElement).style.background = palette.surface1; }}
                onMouseLeave={(e) => { if (!active) (e.currentTarget as HTMLElement).style.background = "transparent"; }}
              >
                {opt.icon && <span style={{ fontSize: 11 }}>{opt.icon}</span>}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{opt.label}</span>
                {active && <span style={{ marginLeft: "auto", fontSize: 10, opacity: 0.6 }}>✓</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

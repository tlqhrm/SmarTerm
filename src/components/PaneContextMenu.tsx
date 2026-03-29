import { useEffect, useRef } from "react";
import type { CatppuccinPalette } from "../lib/theme";

export interface ContextMenuOption {
  label: string;
  shortcut?: string;
  action: () => void;
  disabled?: boolean;
  separator?: boolean;
  checked?: boolean;
  keepOpen?: boolean;
}

interface PaneContextMenuProps {
  x: number;
  y: number;
  options: ContextMenuOption[];
  palette: CatppuccinPalette;
  onClose: () => void;
}

export default function PaneContextMenu({ x, y, options, palette, onClose }: PaneContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler, true);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", keyHandler, true);
    };
  }, [onClose]);

  // Adjust position to keep menu in viewport
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
      menu.style.left = `${x - rect.width}px`;
    }
    if (rect.bottom > window.innerHeight) {
      menu.style.top = `${y - rect.height}px`;
    }
  }, [x, y]);

  return (
    <div
      ref={menuRef}
      style={{
        position: "fixed",
        left: x,
        top: y,
        zIndex: 10000,
        background: palette.surface0,
        border: `1px solid ${palette.surface1}`,
        borderRadius: 8,
        padding: "4px 0",
        minWidth: 180,
        boxShadow: `0 4px 16px rgba(0,0,0,0.3)`,
      }}
    >
      {options.map((opt, i) =>
        opt.separator ? (
          <div
            key={i}
            style={{
              height: 1,
              background: palette.surface1,
              margin: "4px 8px",
            }}
          />
        ) : (
          <div
            key={i}
            onClick={() => {
              if (!opt.disabled) {
                opt.action();
                if (!opt.keepOpen) onClose();
              }
            }}
            onMouseEnter={(e) => {
              if (!opt.disabled) (e.currentTarget as HTMLElement).style.background = palette.surface1;
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.background = "transparent";
            }}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "6px 12px",
              fontSize: 13,
              color: opt.disabled ? palette.overlay0 : palette.text,
              cursor: opt.disabled ? "default" : "pointer",
              userSelect: "none",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {opt.checked !== undefined && (
                <input
                  type="checkbox"
                  checked={opt.checked}
                  readOnly
                  style={{
                    accentColor: palette.peach,
                    width: 13,
                    height: 13,
                    margin: 0,
                    cursor: "pointer",
                  }}
                />
              )}
              {opt.label}
            </span>
            {opt.shortcut && (
              <span style={{ fontSize: 11, color: palette.overlay0, marginLeft: 16 }}>
                {opt.shortcut}
              </span>
            )}
          </div>
        ),
      )}
    </div>
  );
}

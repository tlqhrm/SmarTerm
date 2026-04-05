import { useCallback, useEffect, useRef, useState } from "react";
import { useAppConfig } from "../lib/config";
import { useI18n } from "../lib/i18n";
import type { Profile } from "../lib/profiles";

export interface Tab {
  id: number;
  title: string;
  panelCount: number;
}

interface TabBarProps {
  tabs: Tab[];
  activeTabId: number | null;
  onSelect: (id: number) => void;
  onClose: (id: number) => void;
  onNewTab: (profileId?: string) => void;
  onRename: (id: number, title: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onOpenSettings: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  profiles: Profile[];
}

export default function TabBar({ tabs, activeTabId, onSelect, onClose, onNewTab, onRename, onReorder, onOpenSettings, sidebarOpen, onToggleSidebar, profiles }: TabBarProps) {
  const { palette } = useAppConfig();
  const { t } = useI18n();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [dragVisual, setDragVisual] = useState<{ fromIndex: number; toIndex: number } | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    startX: number;
    fromIndex: number;
    toIndex: number;
    isDragging: boolean;
  } | null>(null);
  const justDraggedRef = useRef(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [scrollState, setScrollState] = useState({ left: 0, width: 0, scrollWidth: 0 });

  // Detect overflow + update scroll state
  const updateScrollState = useCallback(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    const overflowing = el.scrollWidth > el.clientWidth;
    setIsOverflowing(overflowing);
    if (overflowing) {
      setScrollState({ left: el.scrollLeft, width: el.clientWidth, scrollWidth: el.scrollWidth });
    }
  }, []);

  useEffect(() => {
    updateScrollState();
  }, [tabs.length, updateScrollState]);

  useEffect(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollState]);

  // Track scroll position
  useEffect(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    const handler = () => updateScrollState();
    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, [updateScrollState]);

  // Horizontal wheel scroll
  useEffect(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  // Scroll active tab into view
  useEffect(() => {
    const container = tabsContainerRef.current;
    if (!container || activeTabId === null) return;
    const idx = tabs.findIndex((t) => t.id === activeTabId);
    const child = container.children[idx] as HTMLElement | undefined;
    child?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [activeTabId, tabs]);

  // Focus input when editing starts
  useEffect(() => {
    if (editingId !== null && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  // Close profile menu on outside click
  useEffect(() => {
    if (!profileMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [profileMenuOpen]);

  const startEditing = (tab: Tab) => {
    setEditingId(tab.id);
    setEditValue(tab.title);
  };

  const commitEdit = () => {
    if (editingId !== null && editValue.trim()) {
      onRename(editingId, editValue.trim());
    }
    setEditingId(null);
  };

  const handleTabMouseDown = (e: React.MouseEvent, index: number) => {
    if (editingId !== null || tabs.length <= 1 || e.button !== 0) return;

    const startX = e.clientX;
    dragRef.current = { startX, fromIndex: index, toIndex: index, isDragging: false };

    const handleMove = (me: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;

      if (!d.isDragging) {
        if (Math.abs(me.clientX - d.startX) < 5) return;
        d.isDragging = true;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
      }

      const container = tabsContainerRef.current;
      if (!container) return;
      const children = container.children;
      let newToIndex = d.fromIndex;
      for (let i = 0; i < children.length; i++) {
        const rect = children[i].getBoundingClientRect();
        const midX = rect.left + rect.width / 2;
        if (me.clientX < midX) {
          newToIndex = i;
          break;
        }
        if (i === children.length - 1) {
          newToIndex = i;
        }
      }
      d.toIndex = newToIndex;
      setDragVisual({ fromIndex: d.fromIndex, toIndex: newToIndex });
    };

    const handleUp = () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";

      const d = dragRef.current;
      if (d?.isDragging && d.fromIndex !== d.toIndex) {
        justDraggedRef.current = true;
        requestAnimationFrame(() => { justDraggedRef.current = false; });
        onReorder(d.fromIndex, d.toIndex);
      }
      dragRef.current = null;
      setDragVisual(null);
    };

    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  };

  // Scroll track: click to jump
  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = tabsContainerRef.current;
    const track = e.currentTarget;
    if (!el || !track) return;
    const rect = track.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    el.scrollLeft = ratio * (el.scrollWidth - el.clientWidth);
  };

  // Scroll track: drag thumb
  const handleThumbMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = tabsContainerRef.current;
    if (!el) return;
    const startX = e.clientX;
    const startScroll = el.scrollLeft;
    const trackEl = (e.currentTarget as HTMLElement).parentElement!;
    const trackWidth = trackEl.clientWidth;
    const scrollRange = el.scrollWidth - el.clientWidth;

    const handleMove = (me: MouseEvent) => {
      const dx = me.clientX - startX;
      const scrollDelta = (dx / trackWidth) * el.scrollWidth;
      el.scrollLeft = Math.max(0, Math.min(scrollRange, startScroll + scrollDelta));
    };
    const handleUp = () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);
  };

  // Thumb geometry
  const thumbRatio = scrollState.scrollWidth > 0 ? scrollState.width / scrollState.scrollWidth : 1;
  const thumbLeft = scrollState.scrollWidth > scrollState.width
    ? (scrollState.left / (scrollState.scrollWidth - scrollState.width)) * (1 - thumbRatio) * 100
    : 0;

  return (
    <div style={{ flexShrink: 0, background: palette.mantle }}>
      {/* Tab row */}
      <div
        style={{
          display: "flex",
          alignItems: "stretch",
          height: 36,
          borderBottom: isOverflowing ? "none" : `1px solid ${palette.surface0}`,
          userSelect: "none",
          WebkitAppRegion: "drag",
        } as React.CSSProperties}
      >
        {/* Tabs */}
        <div
          ref={tabsContainerRef}
          className="tabbar-scroll"
          style={{ display: "flex", flex: 1, overflowX: "auto", overflowY: "hidden" }}
        >
          {tabs.map((tab, index) => {
            const active = tab.id === activeTabId;
            const isEditing = editingId === tab.id;
            const isDragging = dragVisual?.fromIndex === index;
            const isDropTarget = dragVisual !== null && dragVisual.toIndex === index && dragVisual.fromIndex !== index;
            return (
              <div
                key={tab.id}
                onMouseDown={(e) => handleTabMouseDown(e, index)}
                onClick={() => {
                  if (justDraggedRef.current) return;
                  onSelect(tab.id);
                }}
                onDoubleClick={() => startEditing(tab)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "0 12px",
                  minWidth: 140,
                  maxWidth: 240,
                  cursor: dragVisual ? "grabbing" : "pointer",
                  background: isDropTarget
                    ? palette.surface0
                    : active ? palette.base : "transparent",
                  borderRight: `1px solid ${palette.surface0}`,
                  borderLeft: isDropTarget ? `3px solid ${palette.blue}` : "3px solid transparent",
                  opacity: isDragging ? 0.35 : 1,
                  transform: isDragging ? "scale(0.95)" : "none",
                  boxShadow: isDropTarget ? `inset 4px 0 8px -4px ${palette.blue}` : "none",
                  outline: isDropTarget ? `1px solid ${palette.blue}` : "none",
                  outlineOffset: "-1px",
                  transition: "opacity 0.15s, transform 0.15s, background 0.1s, border-left 0.1s, box-shadow 0.1s",
                  WebkitAppRegion: "no-drag",
                } as React.CSSProperties}
              >
                {isEditing ? (
                  <input
                    ref={inputRef}
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={commitEdit}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitEdit();
                      if (e.key === "Escape") setEditingId(null);
                      e.stopPropagation();
                    }}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color: palette.text,
                      background: palette.surface0,
                      border: `1px solid ${palette.blue}`,
                      borderRadius: 3,
                      padding: "1px 4px",
                      outline: "none",
                      minWidth: 0,
                    }}
                  />
                ) : (
                  <span
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color: active ? palette.text : palette.overlay0,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {tab.title}
                  </span>
                )}
                {tab.panelCount > 1 && (
                  <span
                    style={{
                      fontSize: 10,
                      color: active ? palette.blue : palette.overlay0,
                      background: active ? palette.surface1 : palette.surface0,
                      borderRadius: 4,
                      padding: "1px 5px",
                      lineHeight: "14px",
                      flexShrink: 0,
                      fontWeight: 600,
                    }}
                  >
                    {tab.panelCount}
                  </span>
                )}
                {tabs.length === 1 && !isEditing && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      onNewTab();
                    }}
                    onMouseEnter={(e) => {
                      (e.target as HTMLElement).style.color = palette.text;
                    }}
                    onMouseLeave={(e) => {
                      (e.target as HTMLElement).style.color = palette.overlay0;
                    }}
                    style={{
                      fontSize: 16,
                      lineHeight: 1,
                      color: palette.overlay0,
                      borderRadius: 4,
                      padding: "1px 3px",
                      cursor: "pointer",
                    }}
                  >
                    +
                  </span>
                )}
                {tabs.length > 1 && !isEditing && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose(tab.id);
                    }}
                    onMouseEnter={(e) => {
                      (e.target as HTMLElement).style.color = palette.red;
                    }}
                    onMouseLeave={(e) => {
                      (e.target as HTMLElement).style.color = active ? palette.subtext0 : palette.surface2;
                    }}
                    style={{
                      fontSize: 14,
                      lineHeight: 1,
                      color: active ? palette.subtext0 : palette.surface2,
                      borderRadius: 4,
                      padding: "1px 3px",
                      cursor: "pointer",
                    }}
                  >
                    ×
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* New tab button (with profile dropdown) */}
        <div
          ref={profileMenuRef}
          style={{
            display: "flex",
            alignItems: "center",
            flexShrink: 0,
            position: "relative",
            WebkitAppRegion: "no-drag",
          } as React.CSSProperties}
        >
          <div
            onClick={() => onNewTab()}
            onContextMenu={(e) => {
              if (profiles.length > 0) {
                e.preventDefault();
                setProfileMenuOpen((prev) => !prev);
              }
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.color = palette.text;
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.color = palette.overlay0;
            }}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: profiles.length > 0 ? 28 : 36,
              height: "100%",
              color: palette.overlay0,
              fontSize: 18,
              cursor: "pointer",
            }}
          >
            +
          </div>
          {profiles.length > 0 && (
            <div
              onClick={() => setProfileMenuOpen((prev) => !prev)}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.color = palette.text;
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.color = palette.overlay0;
              }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 14,
                height: "100%",
                color: palette.overlay0,
                fontSize: 8,
                cursor: "pointer",
              }}
            >
              ▾
            </div>
          )}
          {profileMenuOpen && profiles.length > 0 && (
            <div
              style={{
                position: "absolute",
                top: "100%",
                left: 0,
                zIndex: 100,
                minWidth: 180,
                borderRadius: 8,
                border: `1px solid ${palette.surface1}`,
                background: palette.surface0,
                boxShadow: `0 8px 24px ${palette.crust}80`,
                padding: "4px 0",
                overflow: "hidden",
              }}
            >
              <div
                onClick={() => { onNewTab(); setProfileMenuOpen(false); }}
                onMouseEnter={(e) => { e.currentTarget.style.background = `${palette.surface1}60`; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                style={{
                  padding: "7px 12px",
                  fontSize: 12,
                  color: palette.text,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span style={{ opacity: 0.5, fontSize: 10 }}>$</span>
                {t("tabbar.defaultShell")}
              </div>
              <div style={{ height: 1, background: palette.surface1, margin: "2px 8px", opacity: 0.5 }} />
              {profiles.map((p) => (
                <div
                  key={p.id}
                  onClick={() => { onNewTab(p.id); setProfileMenuOpen(false); }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = `${palette.surface1}60`; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                  style={{
                    padding: "7px 12px",
                    fontSize: 12,
                    color: palette.text,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <span style={{ opacity: 0.5, fontSize: 10 }}>
                    {p.isDefault ? "★" : "○"}
                  </span>
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {p.name}
                  </span>
                  {p.shell && (
                    <span style={{ fontSize: 10, color: palette.subtext0, opacity: 0.6 }}>
                      {p.shell.split("/").pop()}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Settings gear button */}
        <div
          onClick={onOpenSettings}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.color = palette.text;
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.color = palette.overlay0;
          }}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 30,
            color: palette.overlay0,
            fontSize: 14,
            cursor: "pointer",
            flexShrink: 0,
            WebkitAppRegion: "no-drag",
          } as React.CSSProperties}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </div>

        {/* Sidebar toggle button */}
        <div
          onClick={onToggleSidebar}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.color = palette.text;
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.color = sidebarOpen ? palette.blue : palette.overlay0;
          }}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 30,
            color: sidebarOpen ? palette.blue : palette.overlay0,
            fontSize: 14,
            cursor: "pointer",
            flexShrink: 0,
            WebkitAppRegion: "no-drag",
          } as React.CSSProperties}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <line x1="15" y1="3" x2="15" y2="21" />
          </svg>
        </div>

        {/* Tab count badge (far right, only when overflowing) */}
        {isOverflowing && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 8px",
              flexShrink: 0,
              borderLeft: `1px solid ${palette.surface0}`,
              WebkitAppRegion: "no-drag",
            } as React.CSSProperties}
          >
            <span
              style={{
                fontSize: 10,
                color: palette.subtext0,
                background: palette.surface0,
                borderRadius: 4,
                padding: "1px 6px",
                lineHeight: "14px",
                fontWeight: 600,
              }}
            >
              {tabs.length}
            </span>
          </div>
        )}
      </div>

      {/* Scroll track (only when overflowing) */}
      {isOverflowing && (
        <div
          onClick={handleTrackClick}
          style={{
            height: 3,
            background: palette.surface0,
            cursor: "pointer",
            position: "relative",
            borderBottom: `1px solid ${palette.surface0}`,
          }}
        >
          <div
            onMouseDown={handleThumbMouseDown}
            style={{
              position: "absolute",
              top: 0,
              height: "100%",
              left: `${thumbLeft}%`,
              width: `${thumbRatio * 100}%`,
              minWidth: 20,
              background: palette.overlay0,
              borderRadius: 2,
              cursor: "grab",
            }}
          />
        </div>
      )}
    </div>
  );
}

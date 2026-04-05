import { useCallback, useRef, useState } from "react";
import type { SplitNode } from "../lib/split-utils";
import type { CatppuccinPalette } from "../lib/theme";
import { useI18n, type Messages } from "../lib/i18n";
import Terminal, { getSelection, copySelection, pasteToTerm, selectAllTerm } from "./Terminal";
import type { ParsedSSH } from "../lib/ssh";
import type { GitStatus } from "../App";
import PaneContextMenu, { type ContextMenuOption } from "./PaneContextMenu";

// ── Path display helpers ────────────────────────────────────────
const HOME_REGEX = /^\/Users\/([^/]+)/;

function formatPanelLabel(cwd: string | undefined, panelIndex: number): { user: string; path: string; index: number } {
  if (!cwd) return { user: "user", path: "~", index: panelIndex };
  const userMatch = cwd.match(HOME_REGEX);
  const user = userMatch?.[1] ?? "user";
  const shortPath = userMatch ? cwd.replace(HOME_REGEX, "~") : cwd;
  return { user, path: shortPath, index: panelIndex };
}

// ── Props ───────────────────────────────────────────────────────
interface SplitPaneProps {
  node: SplitNode;
  panelPtyMap: Record<string, number>;
  panelCwdMap: Record<string, string>;
  panelTitleMap: Record<string, string>;
  panelIndexMap: Record<string, number>;
  activePanelId: string;
  broadcastTargets: string[];
  broadcastPtyIds: number[];
  isTabActive: boolean;
  palette: CatppuccinPalette;
  totalPanelCount: number;
  onPanelFocus: (panelId: string) => void;
  onSplit: (panelId: string, direction: "row" | "column") => void;
  onClosePane: (panelId: string) => void;
  onCwdChange: (panelId: string, cwd: string) => void;
  onTitleChange: (panelId: string, title: string) => void;
  onSetBroadcastTargets: (targets: string[]) => void;
  onSwapPanels: (fromPanelId: string, toPanelId: string) => void;
  onOpenSettings: () => void;
  onSSHDetected?: (panelId: string, parsed: ParsedSSH, password?: string) => void;
  searchPanelId: string | null;
  onCloseSearch: () => void;
  onNewTab: () => void;
  onCloseTab: () => void;
  onFind: (panelId: string) => void;
  onToggleSidebar: () => void;
  onSaveBookmark: () => void;
  onClearTerminal: (panelId: string) => void;
  sidebarOpen?: boolean;
  onCommandExecuted?: (panelId: string, command: string) => void;
  panelGitMap?: Record<string, GitStatus | null>;
}

export default function SplitPane(props: SplitPaneProps) {
  const {
    node,
    panelPtyMap,
    panelCwdMap,
    panelTitleMap,
    panelIndexMap,
    activePanelId,
    broadcastTargets,
    broadcastPtyIds,
    isTabActive,
    palette,
    totalPanelCount,
    onPanelFocus,
    onSplit,
    onClosePane,
    onCwdChange,
    onTitleChange,
    onSetBroadcastTargets,
    onSwapPanels,
    onOpenSettings,
    onSSHDetected,
    searchPanelId,
    onCloseSearch,
    onNewTab,
    onCloseTab,
    onFind,
    onToggleSidebar,
    onSaveBookmark,
    onClearTerminal,
    sidebarOpen,
    onCommandExecuted,
    panelGitMap,
  } = props;

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; panelId: string } | null>(null);
  const { messages } = useI18n();

  if (node.type === "leaf") {
    const isActive = isTabActive && node.panelId === activePanelId;
    const ptyId = panelPtyMap[node.panelId];
    if (ptyId == null) return null;

    const hasSplits = totalPanelCount > 1;
    const cwd = panelCwdMap[node.panelId];
    const panelIndex = panelIndexMap[node.panelId] ?? 0;
    const processTitle = panelTitleMap[node.panelId];
    const showTitle = processTitle && !processTitle.includes('/');
    const label = formatPanelLabel(cwd, panelIndex);
    const isBroadcasting = broadcastTargets.length > 0;
    const showBroadcast = isBroadcasting && (isActive || broadcastTargets.includes(node.panelId));
    const gitStatus = panelGitMap?.[node.panelId];

    const startPanelDrag = (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const panelId = node.panelId;
      let isDragging = false;

      const resetHighlights = () => {
        document.querySelectorAll<HTMLElement>("[data-panel-id]").forEach((el) => {
          el.style.outline = "";
          el.style.outlineOffset = "";
          el.style.opacity = "";
        });
      };

      const handleMove = (me: MouseEvent) => {
        if (!isDragging) {
          if (Math.abs(me.clientX - startX) + Math.abs(me.clientY - startY) < 8) return;
          isDragging = true;
          document.body.style.cursor = "grabbing";
          document.body.style.userSelect = "none";
          // Dim source header
          const sourceEl = document.querySelector<HTMLElement>(`[data-panel-id="${panelId}"]`);
          if (sourceEl) sourceEl.style.opacity = "0.4";
        }

        // Reset all highlights
        document.querySelectorAll<HTMLElement>("[data-panel-id]").forEach((el) => {
          if (el.getAttribute("data-panel-id") !== panelId) {
            el.style.outline = "";
            el.style.outlineOffset = "";
          }
        });

        // Highlight target
        const target = document.elementFromPoint(me.clientX, me.clientY);
        const headerEl = target?.closest<HTMLElement>("[data-panel-id]");
        if (headerEl && headerEl.getAttribute("data-panel-id") !== panelId) {
          headerEl.style.outline = `2px solid ${palette.peach}`;
          headerEl.style.outlineOffset = "-2px";
        }
      };

      const handleUp = (me: MouseEvent) => {
        document.removeEventListener("mousemove", handleMove);
        document.removeEventListener("mouseup", handleUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        resetHighlights();

        if (isDragging) {
          const target = document.elementFromPoint(me.clientX, me.clientY);
          const headerEl = target?.closest<HTMLElement>("[data-panel-id]");
          const targetPanelId = headerEl?.getAttribute("data-panel-id");
          if (targetPanelId && targetPanelId !== panelId) {
            onSwapPanels(panelId, targetPanelId);
          }
        }
      };

      document.addEventListener("mousemove", handleMove);
      document.addEventListener("mouseup", handleUp);
    };

    return (
      <>
        <div
          style={{
            flex: node.flex,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            minHeight: 0,
            boxSizing: "border-box",
          }}
          onMouseDown={(e) => { if (e.button === 0) onPanelFocus(node.panelId); }}
          onContextMenu={(e) => {
            e.preventDefault();
            setCtxMenu({ x: e.clientX, y: e.clientY, panelId: node.panelId });
          }}
        >
          {/* Panel header — only when there are splits */}
          {hasSplits && (
            <div
              data-panel-id={node.panelId}
              onMouseDown={startPanelDrag}
              style={{
                height: 26,
                display: "flex",
                alignItems: "center",
                padding: "0 10px",
                background: isActive ? palette.surface0 : palette.mantle,
                borderBottom: `1px solid ${palette.surface0}`,
                borderLeft: showBroadcast
                  ? `2px solid ${palette.peach}`
                  : isActive ? `2px solid ${palette.blue}` : `2px solid transparent`,
                flexShrink: 0,
                userSelect: "none",
                cursor: "grab",
                gap: 8,
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: showBroadcast ? palette.peach : isActive ? palette.green : palette.surface2,
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: 10,
                  color: isActive ? palette.overlay1 : palette.surface2,
                  fontWeight: 600,
                  flexShrink: 0,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {panelIndex + 1}
              </span>
              <span
                style={{
                  fontSize: 11,
                  color: isActive ? palette.blue : palette.overlay0,
                  fontWeight: 500,
                  flexShrink: 0,
                }}
              >
                {showTitle ? processTitle : label.user}
              </span>
              <span
                style={{
                  fontSize: 11,
                  color: isActive ? palette.text : palette.overlay0,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  minWidth: 0,
                }}
              >
                {label.path}
              </span>
              {gitStatus && (
                <span style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: "auto", flexShrink: 0 }}>
                  <span style={{
                    fontSize: 10,
                    color: gitStatus.is_detached ? palette.red : palette.green,
                    fontWeight: 500,
                  }}>
                    {gitStatus.branch}
                  </span>
                  {(gitStatus.modified > 0 || gitStatus.untracked > 0) && (
                    <span style={{
                      fontSize: 9,
                      color: palette.yellow,
                      background: `${palette.yellow}20`,
                      padding: "0 4px",
                      borderRadius: 3,
                    }}>
                      {gitStatus.modified + gitStatus.untracked}M
                    </span>
                  )}
                  {gitStatus.staged > 0 && (
                    <span style={{
                      fontSize: 9,
                      color: palette.green,
                      background: `${palette.green}20`,
                      padding: "0 4px",
                      borderRadius: 3,
                    }}>
                      {gitStatus.staged}S
                    </span>
                  )}
                </span>
              )}
            </div>
          )}
          <div style={{ flex: 1, position: "relative" }}>
            <Terminal
              tabId={ptyId}
              panelId={node.panelId}
              isActive={isActive}
              cwd={panelCwdMap[node.panelId]}
              disableFocus={sidebarOpen}
              broadcastPtyIds={isActive ? broadcastPtyIds : []}
              onCwdChange={(cwd) => onCwdChange(node.panelId, cwd)}
              onTitleChange={(title) => onTitleChange(node.panelId, title)}
              onSSHDetected={onSSHDetected ? (parsed, password) => onSSHDetected(node.panelId, parsed, password) : undefined}
              onCommandExecuted={onCommandExecuted ? (cmd) => onCommandExecuted(node.panelId, cmd) : undefined}
              showSearch={searchPanelId === node.panelId}
              onCloseSearch={onCloseSearch}
            />
          </div>
        </div>
        {ctxMenu && ctxMenu.panelId === node.panelId && (
          <PaneContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            palette={palette}
            onClose={() => setCtxMenu(null)}
            options={buildContextMenuOptions({
              panelId: node.panelId,
              ptyId: panelPtyMap[node.panelId],
              hasSplits,
              broadcastTargets,
              panelIndexMap,
              panelTitleMap,
              panelCwdMap,
              messages,
              onSplit,
              onClosePane,
              onSetBroadcastTargets,
              onOpenSettings,
              onNewTab,
              onCloseTab,
              onFind,
              onToggleSidebar,
              onSaveBookmark,
              onClearTerminal,
            })}
          />
        )}
      </>
    );
  }

  return (
    <div
      style={{
        flex: node.flex,
        display: "flex",
        flexDirection: node.direction === "row" ? "row" : "column",
        minWidth: 0,
        minHeight: 0,
      }}
    >
      {node.children.map((child, i) => (
        <SplitPaneWithDivider
          key={child.type === "leaf" ? child.panelId : `container-${i}`}
          {...props}
          node={child}
          direction={node.direction}
          showDivider={i > 0}
        />
      ))}
    </div>
  );
}

function buildContextMenuOptions(opts: {
  panelId: string;
  ptyId: number;
  hasSplits: boolean;
  broadcastTargets: string[];
  panelIndexMap: Record<string, number>;
  panelTitleMap: Record<string, string>;
  panelCwdMap: Record<string, string>;
  messages: Messages;
  onSplit: (panelId: string, direction: "row" | "column") => void;
  onClosePane: (panelId: string) => void;
  onSetBroadcastTargets: (targets: string[]) => void;
  onOpenSettings: () => void;
  onNewTab: () => void;
  onCloseTab: () => void;
  onFind: (panelId: string) => void;
  onToggleSidebar: () => void;
  onSaveBookmark: () => void;
  onClearTerminal: (panelId: string) => void;
}): ContextMenuOption[] {
  const {
    panelId, ptyId, hasSplits, broadcastTargets, panelIndexMap, panelTitleMap, panelCwdMap, messages,
    onSplit, onClosePane, onSetBroadcastTargets, onOpenSettings,
    onNewTab, onCloseTab, onFind, onToggleSidebar, onSaveBookmark, onClearTerminal,
  } = opts;

  const hasSel = !!getSelection(ptyId);

  // All panels sorted by index
  const allPanels = Object.entries(panelIndexMap)
    .sort(([, a], [, b]) => a - b);
  const otherIds = allPanels.filter(([id]) => id !== panelId).map(([id]) => id);
  const isAllOn = otherIds.length > 0 && otherIds.every((id) => broadcastTargets.includes(id));

  const broadcastItems: ContextMenuOption[] = [];
  if (hasSplits) {
    broadcastItems.push({
      label: messages["menu.broadcastAll"],
      shortcut: "⌘⇧I",
      action: () => onSetBroadcastTargets(isAllOn ? [] : otherIds),
      checked: isAllOn,
      keepOpen: true,
    });
    for (const [id, idx] of allPanels) {
      const isSelf = id === panelId;
      const title = panelTitleMap[id];
      const showTitle = title && !title.includes('/');
      const lbl = formatPanelLabel(panelCwdMap[id], idx);
      broadcastItems.push({
        label: `${idx + 1}  ${showTitle ? title : lbl.user}  ${lbl.path}`,
        action: isSelf ? () => {} : () => {
          const has = broadcastTargets.includes(id);
          onSetBroadcastTargets(has ? broadcastTargets.filter((t) => t !== id) : [...broadcastTargets, id]);
        },
        checked: isSelf ? true : broadcastTargets.includes(id),
        disabled: isSelf,
        keepOpen: true,
      });
    }
  }

  return [
    { label: messages["terminal.copy"] ?? "Copy", shortcut: "⌘C", action: () => copySelection(ptyId), disabled: !hasSel },
    { label: messages["terminal.paste"] ?? "Paste", shortcut: "⌘V", action: () => pasteToTerm(ptyId) },
    { label: messages["terminal.selectAll"] ?? "Select All", shortcut: "⌘A", action: () => selectAllTerm(ptyId) },
    { label: "", action: () => {}, separator: true },
    { label: messages["menu.newTab"], shortcut: "⌘T", action: onNewTab },
    { label: messages["menu.closeTab"], action: onCloseTab, disabled: !hasSplits },
    { label: "", action: () => {}, separator: true },
    { label: messages["menu.splitRight"], shortcut: "⌘D", action: () => onSplit(panelId, "row") },
    { label: messages["menu.splitDown"], shortcut: "⌘⇧D", action: () => onSplit(panelId, "column") },
    { label: messages["menu.closePane"], shortcut: "⌘W", action: () => onClosePane(panelId) },
    ...(broadcastItems.length > 0 ? [
      { label: "", action: () => {}, separator: true },
      ...broadcastItems,
    ] : []),
    { label: "", action: () => {}, separator: true },
    { label: messages["menu.find"], shortcut: "⌘F", action: () => onFind(panelId) },
    { label: messages["menu.clearTerminal"], shortcut: "⌘K", action: () => onClearTerminal(panelId) },
    { label: "", action: () => {}, separator: true },
    { label: messages["menu.saveBookmark"], shortcut: "⌘⇧S", action: onSaveBookmark },
    { label: messages["menu.toggleSidebar"], shortcut: "⇧S", action: onToggleSidebar },
    { label: messages["menu.settings"], shortcut: "⌘,", action: onOpenSettings },
  ];
}

// ── Child wrapper with resize divider ───────────────────────────
interface SplitPaneWithDividerProps extends SplitPaneProps {
  direction: "row" | "column";
  showDivider: boolean;
}

function SplitPaneWithDivider({
  showDivider,
  direction,
  palette,
  ...rest
}: SplitPaneWithDividerProps) {
  const dividerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startPos = direction === "row" ? e.clientX : e.clientY;
      const divider = dividerRef.current;
      if (!divider) return;

      const prev = divider.previousElementSibling as HTMLElement | null;
      const next = divider.nextElementSibling as HTMLElement | null;
      if (!prev || !next) return;

      const prevSize = direction === "row" ? prev.offsetWidth : prev.offsetHeight;
      const nextSize = direction === "row" ? next.offsetWidth : next.offsetHeight;
      const totalSize = prevSize + nextSize;

      const handleMove = (me: MouseEvent) => {
        const currentPos = direction === "row" ? me.clientX : me.clientY;
        const delta = currentPos - startPos;
        const newPrevSize = Math.max(50, Math.min(totalSize - 50, prevSize + delta));
        const newNextSize = totalSize - newPrevSize;
        prev.style.flex = `${newPrevSize}`;
        next.style.flex = `${newNextSize}`;
      };

      const handleUp = () => {
        document.removeEventListener("mousemove", handleMove);
        document.removeEventListener("mouseup", handleUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.body.style.cursor = direction === "row" ? "col-resize" : "row-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", handleMove);
      document.addEventListener("mouseup", handleUp);
    },
    [direction],
  );

  return (
    <>
      {showDivider && (
        <div
          ref={dividerRef}
          onMouseDown={handleMouseDown}
          style={{
            flexShrink: 0,
            width: direction === "row" ? 4 : "100%",
            height: direction === "row" ? "100%" : 4,
            cursor: direction === "row" ? "col-resize" : "row-resize",
            background: palette.surface0,
          }}
        />
      )}
      <SplitPane palette={palette} {...rest} />
    </>
  );
}

import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { writeText, readText } from "@tauri-apps/plugin-clipboard-manager";
import "@xterm/xterm/css/xterm.css";
import { useAppConfig } from "../lib/config";
import { useI18n } from "../lib/i18n";
import type { ParsedSSH } from "../lib/ssh";
import type { TerminalSession } from "../lib/terminal/types";
import { createTerminalSession } from "../lib/terminal/terminal-session";
import { applyConfig } from "../lib/terminal/xterm-factory";
import { updateOverlayStyle } from "../lib/terminal/ime-handler";
import SearchBar from "./SearchBar";

interface TerminalProps {
  tabId: number;
  panelId: string;
  isActive: boolean;
  cwd?: string;
  disableFocus?: boolean;
  broadcastPtyIds?: number[];
  onCwdChange?: (cwd: string) => void;
  onTitleChange?: (title: string) => void;
  onSSHDetected?: (parsed: ParsedSSH, password?: string) => void;
  onCommandExecuted?: (command: string) => void;
  showSearch?: boolean;
  onCloseSearch?: () => void;
}

// ── Module-level session pool ─────────────────────────────────
const sessionPool = new Map<number, TerminalSession>();

export function setPendingSSHPassword(ptyId: number, password: string | null) {
  const s = sessionPool.get(ptyId);
  if (s) s.pendingSSHPassword = password;
}

export function disposeTerm(ptyId: number) {
  const s = sessionPool.get(ptyId);
  if (!s) return;
  s.dispose();
  sessionPool.delete(ptyId);
}

export function clearTerm(ptyId: number) {
  const s = sessionPool.get(ptyId);
  if (!s) return;
  s.term.clear();
  invoke("pty_write", { tabId: ptyId, data: "\x0c" });
}

export function getSelection(ptyId: number): string {
  return sessionPool.get(ptyId)?.term.getSelection() ?? "";
}

export function copySelection(ptyId: number) {
  const s = sessionPool.get(ptyId);
  if (!s) return;
  const sel = s.term.getSelection();
  if (sel) { writeText(sel); s.term.clearSelection(); }
}

export function pasteToTerm(ptyId: number) {
  const s = sessionPool.get(ptyId);
  if (!s) return;
  readText().then((text) => { if (text) s.sendToPty(text); });
}

export function selectAllTerm(ptyId: number) {
  sessionPool.get(ptyId)?.term.selectAll();
}

export default function Terminal({
  tabId, panelId: _panelId, isActive, cwd: _cwd, disableFocus,
  broadcastPtyIds, onCwdChange, onTitleChange, onSSHDetected,
  onCommandExecuted, showSearch, onCloseSearch,
}: TerminalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<TerminalSession | null>(null);
  const { config, palette } = useAppConfig();
  const { messages } = useI18n();
  const processExitedMsg = messages["terminal.processExited"];
  const ptyId = tabId;


  // ── Keep session callback refs in sync ──────────────────────
  const existing = sessionPool.get(ptyId);
  if (existing) {
    existing.callbacks.onCwdChange = onCwdChange;
    existing.callbacks.onTitleChange = onTitleChange;
    existing.callbacks.onSSHDetected = onSSHDetected;
    existing.callbacks.onCommandExecuted = onCommandExecuted;
    existing.callbacks.processExitedMsg = processExitedMsg;
    existing.broadcastIds = broadcastPtyIds ?? [];
  }

  // ── Main setup (runs once per ptyId mount) ──────────────────
  useEffect(() => {
    if (!containerRef.current) return;

    let session = sessionPool.get(ptyId);

    if (session) {
      // Reattach existing session
      containerRef.current.appendChild(session.wrapper);

      requestAnimationFrame(() => {
        session!.fitAddon.fit();
        invoke("pty_resize", {
          tabId: ptyId,
          rows: session!.term.rows,
          cols: session!.term.cols,
        });
        session!.ansiBuffer.resize(session!.term.cols, session!.term.rows);
      });
    } else {
      // Create new session
      session = createTerminalSession(ptyId, config, palette, {
        onCwdChange, onTitleChange, onSSHDetected, onCommandExecuted,
        processExitedMsg,
      }, broadcastPtyIds ?? []);

      containerRef.current.appendChild(session.wrapper);
      sessionPool.set(ptyId, session);
    }

    sessionRef.current = session;

    // ── Resize observer ───────────────────────────────────────
    const container = containerRef.current;
    const resizeObserver = new ResizeObserver(() => {
      const s = sessionPool.get(ptyId);
      if (!s) return;
      s.fitAddon.fit();
      invoke("pty_resize", { tabId: ptyId, rows: s.term.rows, cols: s.term.cols });
      s.ansiBuffer.resize(s.term.cols, s.term.rows);
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      const s = sessionPool.get(ptyId);
      if (s?.wrapper.parentElement) s.wrapper.remove();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ptyId]);

  // ── Apply config changes to existing session ────────────────
  useEffect(() => {
    const s = sessionRef.current;
    if (!s) return;
    applyConfig(s.term, config);
    updateOverlayStyle(s.overlay, config, palette);
    s.fitAddon.fit();
  }, [config, palette]);

  // ── macOS Edit menu → clipboard via Tauri events ────────────
  useEffect(() => {
    if (!isActive) return;
    const unlisten: (() => void)[] = [];

    listen("menu-undo", () => {
      const s = sessionPool.get(ptyId);
      if (!s) return;
      const snapshot = s.undoStack.pop();
      if (snapshot === undefined) return;
      // Single atomic write: Ctrl+A + Ctrl+K + retype
      s.sendToPty("\x01\x0b" + snapshot);
      s.inputLine = snapshot;
      s.inputCursor = [...snapshot].length;
    }).then((u) => unlisten.push(u));

    listen("menu-copy", () => {
      const s = sessionPool.get(ptyId);
      if (!s) return;
      const sel = s.term.getSelection();
      if (sel) {
        writeText(sel);
        s.term.clearSelection();
      } else {
        s.sendToPty("\x03");
      }
    }).then((u) => unlisten.push(u));

    listen("menu-paste", () => {
      const s = sessionPool.get(ptyId);
      if (!s) return;
      readText().then((text) => { if (text) s.sendToPty(text); });
    }).then((u) => unlisten.push(u));

    listen("menu-select-all", () => {
      const s = sessionPool.get(ptyId);
      if (!s) return;
      const buf = s.term.buffer.active;
      const promptRow = buf.cursorY;
      const promptX = s.promptLength;
      const line = buf.getLine(buf.baseY + promptRow);
      let endX = 0;
      if (line) {
        for (let i = line.length - 1; i >= 0; i--) {
          if (line.getCell(i)?.getChars().trim()) { endX = i + 1; break; }
        }
      }
      const len = Math.max(0, endX - promptX);
      if (len > 0) s.term.select(promptX, promptRow, len);
    }).then((u) => unlisten.push(u));

    return () => { unlisten.forEach((u) => u()); };
  }, [isActive, ptyId]);

  // ── Focus management ────────────────────────────────────────
  useEffect(() => {
    const s = sessionRef.current;
    if (!s) return;

    if (!isActive || disableFocus) {
      s.fakeXtermBlur();
      return;
    }

    s.imeInput.focus();
    s.fakeXtermFocus();

    s.fitAddon.fit();
    invoke("pty_resize", { tabId: ptyId, rows: s.term.rows, cols: s.term.cols });

    const id = setInterval(() => {
      const active = document.activeElement;
      if (active && active !== s.imeInput && (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      )) return;

      if (active !== s.imeInput) s.imeInput.focus();
      s.fakeXtermFocus();
    }, 200);

    return () => clearInterval(id);
  }, [isActive, disableFocus, ptyId]);

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0, overflow: "hidden", contain: "strict" }} />
      {showSearch && sessionRef.current?.searchAddon && (
        <SearchBar
          searchAddon={sessionRef.current.searchAddon}
          palette={palette}
          onClose={() => onCloseSearch?.()}
        />
      )}
    </div>
  );
}

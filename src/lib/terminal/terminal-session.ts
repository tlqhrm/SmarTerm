import { invoke } from "@tauri-apps/api/core";
import { AnsiBuffer } from "../ansi-parser";
import type { AppConfig } from "../config";
import type { CatppuccinPalette } from "../theme";
import type { TerminalSession, TerminalCallbacks } from "./types";
import { createXTerm, type XTermKit } from "./xterm-factory";
import { createImeElements, attachImeListeners } from "./ime-handler";
import { attachKeydownListener } from "./input-router";
import { ProcessTimer, SSHDetector, registerFileLinks } from "./smart-features";
import { createWritePty, attachPtyListeners } from "./pty-router";

/**
 * Create a fully wired TerminalSession.
 * This is the single entry point that assembles all modules.
 */
export function createTerminalSession(
  ptyId: number,
  config: AppConfig,
  palette: CatppuccinPalette,
  callbacks: TerminalCallbacks,
  broadcastIds: number[],
): TerminalSession {
  // ── Create wrapper DOM ──────────────────────────────────────
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position:absolute;inset:0;padding:4px;";

  // ── Create xterm ────────────────────────────────────────────
  const kit: XTermKit = createXTerm(config);
  const { term, fitAddon, searchAddon } = kit;
  term.open(wrapper);
  fitAddon.fit();

  // ── AnsiBuffer ──────────────────────────────────────────────
  const ansiBuffer = new AnsiBuffer(term.cols, term.rows);

  // ── Build session object (shared state) ─────────────────────
  const session: TerminalSession = {
    ptyId,
    term,
    ansiBuffer,
    fitAddon,
    searchAddon,
    wrapper,
    imeInput: null as unknown as HTMLInputElement,    // set below
    overlay: null as unknown as HTMLSpanElement,       // set below

    isAtPrompt: true,
    isRunning: false,
    isAltScreen: false,
    promptLength: 0,
    lastExitCode: null,
    undoStack: [],
    inputLine: "",
    inputCursor: 0,
    selAnchor: null,
    selHead: null,

    callbacks,
    broadcastIds,

    fakeXtermFocus: () => {},  // set below
    fakeXtermBlur: () => {},   // set below

    sendToPty(data: string) {
      invoke("pty_write", { tabId: ptyId, data });
      for (const id of session.broadcastIds) {
        invoke("pty_write", { tabId: id, data });
      }
    },

    dispose: () => {},  // set below
  };

  // ── IME handler ─────────────────────────────────────────────
  const { input: imeInput, overlay } = createImeElements(wrapper, config, palette);
  session.imeInput = imeInput;
  session.overlay = overlay;

  // ── Focus helpers ───────────────────────────────────────────
  const xtermTextarea = wrapper.querySelector(".xterm-helper-textarea") as HTMLTextAreaElement | null;
  if (xtermTextarea) xtermTextarea.setAttribute("tabindex", "-1");

  session.fakeXtermFocus = () => xtermTextarea?.dispatchEvent(new FocusEvent("focus"));
  session.fakeXtermBlur = () => xtermTextarea?.dispatchEvent(new FocusEvent("blur"));

  const focusIme = () => {
    if (document.activeElement !== imeInput) imeInput.focus();
    session.fakeXtermFocus();
  };
  wrapper.addEventListener("mousedown", focusIme);
  wrapper.addEventListener("mouseup", focusIme);

  // ── Mouse selection tracking + triple-click guard ───────────
  const xtermScreen2 = wrapper.querySelector(".xterm-screen") as HTMLElement | null;
  if (xtermScreen2) {
    const mouseToCell = (ev: MouseEvent) => {
      const rect = xtermScreen2.getBoundingClientRect();
      const col = Math.round((ev.clientX - rect.left) / (rect.width / term.cols));
      const row = Math.floor((ev.clientY - rect.top) / (rect.height / term.rows));
      return {
        x: Math.max(0, Math.min(col, term.cols - 1)),
        absY: term.buffer.active.baseY + row,
      };
    };

    xtermScreen2.addEventListener("mousedown", (e) => {
      // Triple-click: select input only (no prompt)
      if (e.detail >= 3 && session.isAtPrompt) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const buf = term.buffer.active;
        const line = buf.getLine(buf.baseY + buf.cursorY);
        if (!line) return;
        let endX = 0;
        for (let i = line.length - 1; i >= 0; i--) {
          if (line.getCell(i)?.getChars().trim()) { endX = i + 1; break; }
        }
        const pLen = session.promptLength || buf.cursorX;
        if (pLen <= 0 || endX <= pLen) return;
        term.select(pLen, buf.cursorY, endX - pLen);
        session.selAnchor = { x: buf.cursorX, absY: buf.baseY + buf.cursorY };
        session.selHead = { x: pLen, absY: buf.baseY + buf.cursorY };
        return;
      }
      // Normal click: record drag start
      if (e.detail === 1) {
        session.selAnchor = mouseToCell(e);
        session.selHead = null;
      }
    }, true);

    xtermScreen2.addEventListener("mouseup", (e) => {
      if (term.hasSelection()) {
        if (!session.selAnchor) {
          // Double-click (word select) or other xterm-initiated selection
          const buf = term.buffer.active;
          session.selAnchor = { x: buf.cursorX, absY: buf.baseY + buf.cursorY };
        }
        session.selHead = mouseToCell(e);
      } else {
        session.selAnchor = null;
        session.selHead = null;
      }
    });
  }

  // ── Modules ─────────────────────────────────────────────────
  const processTimer = new ProcessTimer(wrapper, palette);
  const sshDetector = new SSHDetector();
  const writePty = createWritePty(session, processTimer, sshDetector);

  // ── IME callback: save undo snapshot + track insert ──────────
  const onBeforeWrite = (text: string) => {
    // Save undo snapshot (deduped)
    const top = session.undoStack[session.undoStack.length - 1];
    if (top !== session.inputLine) session.undoStack.push(session.inputLine);
    // Track insert at cursor
    const chars = [...session.inputLine];
    const ins = [...text];
    chars.splice(session.inputCursor, 0, ...ins);
    session.inputLine = chars.join("");
    session.inputCursor += ins.length;
  };

  // ── Wire IME listeners ──────────────────────────────────────
  attachImeListeners(imeInput, overlay, term, wrapper, writePty, onBeforeWrite);

  // ── Wire keydown listener ───────────────────────────────────
  attachKeydownListener(imeInput, session, writePty);

  // ── Wire file links ─────────────────────────────────────────
  registerFileLinks(term);

  // ── Wire PTY listeners ──────────────────────────────────────
  const disposePtyListeners = attachPtyListeners(session, processTimer, sshDetector);

  // ── Initial fit + resize sync ───────────────────────────────
  requestAnimationFrame(() => {
    fitAddon.fit();
    invoke("pty_resize", { tabId: ptyId, rows: term.rows, cols: term.cols });
  });

  // ── Dispose function ────────────────────────────────────────
  session.dispose = () => {
    processTimer.dispose();
    sshDetector.dispose();
    disposePtyListeners();
    term.dispose();
    wrapper.remove();
  };

  return session;
}

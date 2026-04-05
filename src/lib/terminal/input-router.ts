import { writeText, readText } from "@tauri-apps/plugin-clipboard-manager";
import { mapKeyToSequence } from "../terminal-utils";
import type { TerminalSession } from "./types";

/**
 * Attach keydown listener to IME input.
 *
 * Undo & selection-delete share the same mechanism:
 *   1. Update self-tracked inputLine / inputCursor
 *   2. Single atomic PTY write: Ctrl+A Ctrl+K + full line + left-arrows for cursor
 * This is immune to PTY echo latency and works identically for every selection method.
 */
export function attachKeydownListener(
  imeInput: HTMLInputElement,
  session: TerminalSession,
  writePty: (data: string) => void,
): void {

  // ── Core: clear line and retype from tracked state ─────────

  /** Rewrite the entire input line from our tracked state, with correct cursor pos */
  const rewriteLine = () => {
    let payload = "\x01\x0b" + session.inputLine;
    const back = [...session.inputLine].length - session.inputCursor;
    if (back > 0) payload += "\x1b[D".repeat(back);
    writePty(payload);
  };

  // ── Undo helpers ───────────────────────────────────────────

  const saveUndo = () => {
    const top = session.undoStack[session.undoStack.length - 1];
    if (top !== session.inputLine) session.undoStack.push(session.inputLine);
  };

  const performUndo = () => {
    const snapshot = session.undoStack.pop();
    if (snapshot === undefined) return;
    session.inputLine = snapshot;
    session.inputCursor = [...snapshot].length;
    rewriteLine();
  };

  // ── Input tracking helpers ─────────────────────────────────

  const trackInsert = (text: string) => {
    const chars = [...session.inputLine];
    const ins = [...text];
    chars.splice(session.inputCursor, 0, ...ins);
    session.inputLine = chars.join("");
    session.inputCursor += ins.length;
  };

  const trackBackspace = () => {
    if (session.inputCursor <= 0) return;
    const chars = [...session.inputLine];
    chars.splice(session.inputCursor - 1, 1);
    session.inputLine = chars.join("");
    session.inputCursor--;
  };

  const trackDeleteForward = () => {
    const chars = [...session.inputLine];
    if (session.inputCursor >= chars.length) return;
    chars.splice(session.inputCursor, 1);
    session.inputLine = chars.join("");
  };

  /** Remove selected text from tracked inputLine, optionally insert replacement */
  const trackSelectionDelete = (sel: string, replacement?: string) => {
    const idx = session.inputLine.indexOf(sel);
    if (idx < 0) return;
    const chars = [...session.inputLine];
    const selLen = [...sel].length;
    if (replacement) {
      const rep = [...replacement];
      chars.splice(idx, selLen, ...rep);
      session.inputLine = chars.join("");
      session.inputCursor = idx + rep.length;
    } else {
      chars.splice(idx, selLen);
      session.inputLine = chars.join("");
      session.inputCursor = idx;
    }
  };

  const resetInput = () => {
    session.inputLine = "";
    session.inputCursor = 0;
    session.undoStack.length = 0;
  };

  // ── Selection helpers ──────────────────────────────────────

  const clearSel = () => {
    session.selAnchor = null;
    session.selHead = null;
    session.term.clearSelection();
  };

  const applySelection = () => {
    const { selAnchor, selHead } = session;
    if (!selAnchor || !selHead) return;
    const cols = session.term.cols;
    const baseY = session.term.buffer.active.baseY;
    const aLin = selAnchor.absY * cols + selAnchor.x;
    const hLin = selHead.absY * cols + selHead.x;
    const startLin = Math.min(aLin, hLin);
    const len = Math.abs(hLin - aLin);
    if (len > 0) {
      session.term.select(startLin % cols, Math.floor(startLin / cols) - baseY, len);
    } else {
      session.term.clearSelection();
    }
  };

  // ── Main keydown handler ───────────────────────────────────

  imeInput.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;

    // ── Cmd+Z: undo ──────────────────────────────────────────
    if (e.metaKey && e.key === "z") {
      e.preventDefault();
      performUndo();
      imeInput.value = "";
      return;
    }

    // ── Cmd+C: copy / SIGINT ─────────────────────────────────
    if (e.metaKey && e.key === "c") {
      e.preventDefault();
      const sel = session.term.getSelection();
      if (sel) {
        writeText(sel);
        session.term.clearSelection();
      } else {
        writePty("\x03");
        resetInput();
      }
      session.selAnchor = null;
      session.selHead = null;
      imeInput.value = "";
      return;
    }

    // ── Cmd+A: select current input ──────────────────────────
    if (e.metaKey && e.key === "a") {
      e.preventDefault();
      const buf = session.term.buffer.active;
      const promptRow = buf.cursorY;
      const promptX = session.promptLength;
      const line = buf.getLine(buf.baseY + promptRow);
      let endX = 0;
      if (line) {
        for (let i = line.length - 1; i >= 0; i--) {
          if (line.getCell(i)?.getChars().trim()) { endX = i + 1; break; }
        }
      }
      const len = Math.max(0, endX - promptX);
      if (len > 0) {
        session.term.select(promptX, promptRow, len);
        const absY = buf.baseY + promptRow;
        session.selAnchor = { x: buf.cursorX, absY };
        session.selHead = { x: promptX, absY };
      }
      imeInput.value = "";
      return;
    }

    // ── Cmd+V: paste ─────────────────────────────────────────
    if (e.metaKey && e.key === "v") {
      e.preventDefault();
      const hasSel = session.term.hasSelection();
      const sel = hasSel ? session.term.getSelection() : null;

      readText().then((text) => {
        if (!text) return;
        saveUndo();
        if (sel) {
          trackSelectionDelete(sel, text);
          rewriteLine();
        } else {
          trackInsert(text);
          writePty(text);
        }
      }).catch(() => {});
      clearSel();
      imeInput.value = "";
      return;
    }

    // ── Selection + typing/delete → unified rewrite ──────────
    // Works identically for shift+arrow, double-click, triple-click, drag, Cmd+A
    {
      const hasSel = session.term.hasSelection();
      const sel = hasSel ? session.term.getSelection() : null;

      if (hasSel && sel) {
        const isAction = e.key === "Backspace" || e.key === "Delete"
          || (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey);

        if (isAction) {
          e.preventDefault();
          const isTyping = e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
          saveUndo();
          trackSelectionDelete(sel, isTyping ? e.key : undefined);
          rewriteLine();
          clearSel();
          imeInput.value = "";
          return;
        }
      }
    }

    // ── Shift+Arrow: text selection ──────────────────────────
    if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
      if (arrows.includes(e.key)) {
        e.preventDefault();
        const buf = session.term.buffer.active;
        const cols = session.term.cols;

        if (!session.selAnchor) {
          const x = buf.cursorX;
          const absY = buf.baseY + buf.cursorY;
          session.selAnchor = { x, absY };
          session.selHead = { x, absY };
        }

        const h = session.selHead!;
        const promptAbsY = session.selAnchor!.absY;
        const promptEndX = session.promptLength;

        switch (e.key) {
          case "ArrowLeft":  h.x--; if (h.x < 0) { h.x = cols - 1; h.absY--; } break;
          case "ArrowRight": h.x++; if (h.x >= cols) { h.x = 0; h.absY++; } break;
          case "ArrowUp":    h.absY--; break;
          case "ArrowDown":  h.absY++; break;
        }
        if (h.absY === promptAbsY && h.x < promptEndX) h.x = promptEndX;
        if (h.absY < promptAbsY) { h.absY = promptAbsY; h.x = promptEndX; }

        applySelection();
        imeInput.value = "";
        return;
      }
    }

    // ── Non-shift clears selection ───────────────────────────
    if (!e.shiftKey) {
      session.selAnchor = null;
      session.selHead = null;
    }

    // ── Enter: reset tracking ────────────────────────────────
    if (e.key === "Enter") {
      resetInput();
    }

    // ── Tab / Up / Down: can't track ─────────────────────────
    if (e.key === "Tab" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      resetInput();
    }

    // ── Backspace ────────────────────────────────────────────
    if (e.key === "Backspace" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      saveUndo();
      trackBackspace();
      writePty("\x7f");
      imeInput.value = "";
      return;
    }

    // ── Delete key ───────────────────────────────────────────
    if (e.key === "Delete" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      saveUndo();
      trackDeleteForward();
      writePty("\x1b[3~");
      imeInput.value = "";
      return;
    }

    // ── Ctrl+key editing ─────────────────────────────────────
    if (e.ctrlKey && !e.metaKey) {
      if (e.key === "a") session.inputCursor = 0;
      if (e.key === "e") session.inputCursor = [...session.inputLine].length;

      if (e.key === "u") {
        e.preventDefault();
        saveUndo();
        const chars = [...session.inputLine];
        session.inputLine = chars.slice(session.inputCursor).join("");
        session.inputCursor = 0;
        writePty("\x15");
        imeInput.value = "";
        return;
      }
      if (e.key === "k") {
        e.preventDefault();
        saveUndo();
        session.inputLine = [...session.inputLine].slice(0, session.inputCursor).join("");
        writePty("\x0b");
        imeInput.value = "";
        return;
      }
      if (e.key === "w") {
        e.preventDefault();
        saveUndo();
        const chars = [...session.inputLine];
        let i = session.inputCursor - 1;
        while (i >= 0 && chars[i] === " ") i--;
        while (i >= 0 && chars[i] !== " ") i--;
        const nc = i + 1;
        chars.splice(nc, session.inputCursor - nc);
        session.inputLine = chars.join("");
        session.inputCursor = nc;
        writePty("\x17");
        imeInput.value = "";
        return;
      }
    }

    // ── Arrow keys: track cursor ─────────────────────────────
    if (!e.shiftKey && !e.metaKey && !e.ctrlKey) {
      const len = [...session.inputLine].length;
      if (e.key === "ArrowLeft")  session.inputCursor = Math.max(0, session.inputCursor - 1);
      if (e.key === "ArrowRight") session.inputCursor = Math.min(len, session.inputCursor + 1);
      if (e.key === "Home") session.inputCursor = 0;
      if (e.key === "End")  session.inputCursor = len;
    }

    // ── Single printable char ────────────────────────────────
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      saveUndo();
      trackInsert(e.key);
      writePty(e.key);
      imeInput.value = "";
      return;
    }

    // ── Fallback: mapKeyToSequence (function keys etc.) ──────
    const seq = mapKeyToSequence(e, session.term);
    if (seq === null) return;
    e.preventDefault();
    if (seq.length > 0) writePty(seq);
    imeInput.value = "";
  });
}

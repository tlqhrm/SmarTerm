import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { SearchAddon } from "@xterm/addon-search";
import "@xterm/xterm/css/xterm.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { mapKeyToSequence, wcwidth } from "../lib/terminal-utils";
import { useAppConfig, getXtermThemeFromConfig } from "../lib/config";
import { useI18n } from "../lib/i18n";
import { parseSSHCommand, isSSHError, type ParsedSSH } from "../lib/ssh";
import SearchBar from "./SearchBar";
import InputBar, { type StyledCell } from "./InputBar";

interface TerminalProps {
  tabId: number;
  panelId: string;
  isActive: boolean;
  cwd?: string;
  disableFocus?: boolean;
  broadcastPtyIds?: number[];
  onCwdChange?: (cwd: string) => void;
  onTitleChange?: (title: string) => void;
  onSSHDetected?: (parsed: ParsedSSH) => void;
  onCommandExecuted?: (command: string) => void;
  showSearch?: boolean;
  onCloseSearch?: () => void;
}

// Parse OSC 7 (CWD reporting) from terminal output
// Format: ESC ] 7 ; file://hostname/path BEL
const OSC7_REGEX = /\x1b\]7;file:\/\/[^/]*(\/[^\x07\x1b]*?)(?:\x07|\x1b\\)/;
const OSC_TITLE_REGEX = /\x1b\](?:0|2);([^\x07\x1b]*?)(?:\x07|\x1b\\)/;

// ── Module-level terminal pool ────────────────────────────────
// Preserves xterm instances across React re-mounts during splits.
// When a split changes the tree structure, React unmounts and remounts
// the Terminal component. The pool keeps the xterm instance alive so
// the buffer/scrollback isn't lost.

interface PoolEntry {
  term: XTerm;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  wrapper: HTMLDivElement;
  imeInput: HTMLInputElement;
  overlay: HTMLSpanElement;
  fakeXtermFocus: () => void;
  fakeXtermBlur: () => void;
  // Mutable refs for callbacks that change between mounts
  cwdChangeRef: { current?: (cwd: string) => void };
  titleChangeRef: { current?: (title: string) => void };
  sshDetectedRef: { current?: (parsed: ParsedSSH) => void };
  commandExecRef: { current?: (command: string) => void };
  broadcastRef: { current: number[] };
  msgRef: { current: string };
  // Display refs for InputBar
  inputDisplayRef: { current?: (cells: StyledCell[]) => void };
  cursorPosRef: { current?: (pos: number) => void };
  altScreenRef: { current?: (alt: boolean) => void };
  runningRef: { current?: (running: boolean) => void };
  // Cleanup for PTY listeners (called on actual dispose)
  disposeListeners: () => void;
}

const termPool = new Map<number, PoolEntry>();

/** Call this when actually closing a pane/tab to clean up the terminal */
export function disposeTerm(ptyId: number) {
  const entry = termPool.get(ptyId);
  if (!entry) return;
  entry.disposeListeners();
  entry.term.dispose();
  entry.wrapper.remove();
  termPool.delete(ptyId);
}

export function clearTerm(ptyId: number) {
  const entry = termPool.get(ptyId);
  if (!entry) return;
  entry.term.clear();
}

export default function Terminal({ tabId, panelId: _panelId, isActive, cwd: _cwd, disableFocus, broadcastPtyIds, onCwdChange, onTitleChange, onSSHDetected, onCommandExecuted, showSearch, onCloseSearch }: TerminalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const imeInputRef = useRef<HTMLInputElement | null>(null);
  const fakeXtermFocusRef = useRef<(() => void) | null>(null);
  const fakeXtermBlurRef = useRef<(() => void) | null>(null);
  const { config, palette } = useAppConfig();
  const { messages } = useI18n();
  const processExitedMsg = messages["terminal.processExited"];
  const ptyId = tabId;

  const [inputCells, setInputCells] = useState<StyledCell[]>([]);
  const [inputCursorPos, setInputCursorPos] = useState(0);
  const [isAltScreen, setIsAltScreen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);

  // ── Keep pool entry callback refs in sync ─────────────────────
  const entry = termPool.get(ptyId);
  if (entry) {
    entry.cwdChangeRef.current = onCwdChange;
    entry.titleChangeRef.current = onTitleChange;
    entry.sshDetectedRef.current = onSSHDetected;
    entry.commandExecRef.current = onCommandExecuted;
    entry.broadcastRef.current = broadcastPtyIds ?? [];
    entry.msgRef.current = processExitedMsg;
    entry.inputDisplayRef.current = setInputCells;
    entry.cursorPosRef.current = setInputCursorPos;
    entry.altScreenRef.current = setIsAltScreen;
    entry.runningRef.current = setIsRunning;
  }

  // ── Main xterm setup (runs once per ptyId mount) ──────────────
  useEffect(() => {
    if (!containerRef.current) return;

    let poolEntry = termPool.get(ptyId);

    if (poolEntry) {
      // ── Reattach existing terminal from pool ──────────────────
      containerRef.current.appendChild(poolEntry.wrapper);
      termRef.current = poolEntry.term;
      fitAddonRef.current = poolEntry.fitAddon;
      searchAddonRef.current = poolEntry.searchAddon;
      imeInputRef.current = poolEntry.imeInput;
      fakeXtermFocusRef.current = poolEntry.fakeXtermFocus;
      fakeXtermBlurRef.current = poolEntry.fakeXtermBlur;

      // Re-fit after reattach
      requestAnimationFrame(() => {
        poolEntry!.fitAddon.fit();
        invoke("pty_resize", {
          tabId: ptyId,
          rows: poolEntry!.term.rows,
          cols: poolEntry!.term.cols,
        });
      });
    } else {
      // ── Create new terminal ───────────────────────────────────
      const wrapper = document.createElement("div");
      wrapper.style.cssText = "position:absolute;inset:0;padding:4px;";
      containerRef.current.appendChild(wrapper);

      const term = new XTerm({
        allowProposedApi: true,
        cursorBlink: true,
        cursorInactiveStyle: "none",
        fontSize: config.font.size,
        fontFamily: config.font.family,
        lineHeight: config.font.lineHeight,
        theme: getXtermThemeFromConfig(config),
      });

      const fitAddon = new FitAddon();
      const webLinksAddon = new WebLinksAddon();
      const unicode11Addon = new Unicode11Addon();
      const searchAddon = new SearchAddon();

      term.loadAddon(fitAddon);
      term.loadAddon(webLinksAddon);
      term.loadAddon(unicode11Addon);
      term.loadAddon(searchAddon);
      term.unicode.activeVersion = "11";

      term.open(wrapper);
      termRef.current = term;
      fitAddonRef.current = fitAddon;
      searchAddonRef.current = searchAddon;

      // ── Block xterm keyboard ─────────────────────────────────
      term.attachCustomKeyEventHandler(() => false);

      // ── Mutable callback refs ────────────────────────────────
      const cwdChangeRef = { current: onCwdChange };
      const titleChangeRef = { current: onTitleChange };
      const sshDetectedRef = { current: onSSHDetected };
      const commandExecRef = { current: onCommandExecuted };
      const broadcastRef = { current: broadcastPtyIds ?? [] };
      const msgRef = { current: processExitedMsg };
      const inputDisplayRef: { current?: (cells: StyledCell[]) => void } = { current: undefined };
      const cursorPosRef: { current?: (pos: number) => void } = { current: undefined };
      const altScreenRef: { current?: (alt: boolean) => void } = { current: undefined };
      const runningRef: { current?: (running: boolean) => void } = { current: undefined };

      // ── PTY state ────────────────────────────────────────
      let pendingSSH: ParsedSSH | null = null;
      let sshTimer: ReturnType<typeof setTimeout> | null = null;
      let isRunningValue = false;
      let isAltScreenValue = false;
      let promptLength = 0;

      // ── Hidden IME-capable input ─────────────────────────────
      const imeInput = document.createElement("input");
      imeInput.type = "text";
      imeInput.autocomplete = "off";
      imeInput.setAttribute("autocorrect", "off");
      imeInput.setAttribute("autocapitalize", "off");
      imeInput.setAttribute("spellcheck", "false");
      imeInput.style.cssText = `
        position: absolute;
        left: 0; top: 0;
        width: 1px; height: 1px;
        opacity: 0;
        pointer-events: none;
        z-index: 100;
        font-size: 16px;
        border: none; outline: none;
        padding: 0; margin: 0;
        caret-color: transparent;
      `;
      wrapper.appendChild(imeInput);
      imeInputRef.current = imeInput;

      // ── Focus helpers ────────────────────────────────────────
      const xtermTextarea = wrapper.querySelector(
        ".xterm-helper-textarea"
      ) as HTMLTextAreaElement | null;
      if (xtermTextarea) {
        xtermTextarea.setAttribute("tabindex", "-1");
      }

      const fakeXtermFocus = () => {
        xtermTextarea?.dispatchEvent(new FocusEvent("focus"));
      };
      const fakeXtermBlur = () => {
        xtermTextarea?.dispatchEvent(new FocusEvent("blur"));
      };
      fakeXtermFocusRef.current = fakeXtermFocus;
      fakeXtermBlurRef.current = fakeXtermBlur;

      const focusIme = () => {
        if (document.activeElement !== imeInput) imeInput.focus();
        fakeXtermFocus();
      };

      wrapper.addEventListener("mousedown", focusIme);
      wrapper.addEventListener("mouseup", focusIme);

      // ── Composition overlay ──────────────────────────────────
      let isComposing = false;
      let pendingCursorOffset = 0;

      const overlay = document.createElement("span");
      overlay.style.cssText = `
        position: absolute;
        display: none;
        color: ${palette.text};
        background: ${palette.base};
        font-size: ${config.font.size}px;
        font-family: ${config.font.family};
        z-index: 200;
        pointer-events: none;
        white-space: pre;
        border-bottom: 2px solid ${palette.rosewater};
        padding: 0;
        margin: 0;
        box-sizing: border-box;
      `;

      const xtermScreen = wrapper.querySelector(".xterm-screen") as HTMLElement | null;
      const overlayParent = xtermScreen ?? wrapper;
      if (xtermScreen) xtermScreen.style.position = "relative";
      overlayParent.appendChild(overlay);

      const getCellSize = () => {
        const screen = wrapper.querySelector(".xterm-screen");
        if (!screen) return { w: 8.4, h: 17 };
        return {
          w: screen.clientWidth / term.cols,
          h: screen.clientHeight / term.rows,
        };
      };

      const positionOverlay = () => {
        const { w, h } = getCellSize();
        overlay.style.left = ((term.buffer.active.cursorX + pendingCursorOffset) * w) + "px";
        overlay.style.top = (term.buffer.active.cursorY * h) + "px";
        overlay.style.height = h + "px";
        overlay.style.lineHeight = h + "px";
      };

      // ── Helper: send data to PTY + broadcast targets ────────
      const sendToPty = (data: string) => {
        invoke("pty_write", { tabId: ptyId, data });
        for (const id of broadcastRef.current) {
          invoke("pty_write", { tabId: id, data });
        }
      };

      // ── Helper: read current input from xterm buffer ──────
      const readInputFromBuffer = (): string => {
        const buf = term.buffer.active;
        const line = buf.getLine(buf.cursorY);
        if (!line) return "";
        const fullText = line.translateToString(true);
        return promptLength > 0 ? fullText.slice(promptLength) : fullText;
      };

      // ── Helper: sync InputBar from xterm buffer (cell-level) ──
      const syncInputBar = () => {
        if (isRunningValue || isAltScreenValue) return;
        const buf = term.buffer.active;
        const line = buf.getLine(buf.cursorY);
        if (!line) return;

        const cells: StyledCell[] = [];
        for (let x = 0; x < term.cols; x++) {
          const cell = line.getCell(x);
          if (!cell) break;
          if (cell.getWidth() === 0) continue; // wide-char continuation
          cells.push({
            char: cell.getChars() || " ",
            fgColor: cell.getFgColor(),
            fgMode: cell.getFgColorMode(),
            bgColor: cell.getBgColor(),
            bgMode: cell.getBgColorMode(),
            bold: !!cell.isBold(),
            dim: !!cell.isDim(),
            italic: !!cell.isItalic(),
            underline: !!cell.isUnderline(),
            inverse: !!cell.isInverse(),
          });
        }
        // Trim trailing default-colored spaces
        while (cells.length > 0) {
          const last = cells[cells.length - 1];
          if (last.char === " " && last.fgMode === 0 && last.bgMode === 0) cells.pop();
          else break;
        }

        inputDisplayRef.current?.(cells);
        cursorPosRef.current?.(buf.cursorX);
      };

      // ── Pass-through PTY write ──────────────────────────────
      // All keys → PTY directly; InputBar synced from xterm buffer
      const writePty = (data: string) => {
        // Detect Enter for command recording + running state
        if (!isAltScreenValue && (data.includes("\r") || data.includes("\n"))) {
          if (!isRunningValue) {
            const enterIdx = data.search(/[\r\n]/);
            const preEnter = data.slice(0, enterIdx);
            const bufferText = readInputFromBuffer();
            const cmd = bufferText + preEnter;
            if (cmd.trim()) {
              commandExecRef.current?.(cmd.trim());
              const parsed = parseSSHCommand(cmd);
              if (parsed) {
                if (sshTimer) clearTimeout(sshTimer);
                pendingSSH = parsed;
                sshTimer = setTimeout(() => {
                  if (pendingSSH) { sshDetectedRef.current?.(pendingSSH); pendingSSH = null; }
                  sshTimer = null;
                }, 3000);
              }
              runningRef.current?.(true);
              isRunningValue = true;
            }
            inputDisplayRef.current?.([]);
            cursorPosRef.current?.(0);
          }
        }

        // Ctrl+C at prompt — cancel SSH detection
        if (data === "\x03" && !isRunningValue) {
          if (sshTimer) { clearTimeout(sshTimer); sshTimer = null; pendingSSH = null; }
        }

        sendToPty(data);
      };

      imeInput.addEventListener("compositionstart", () => {
        isComposing = true;
        positionOverlay();
        overlay.style.display = "inline";
        overlay.textContent = "";
      });

      imeInput.addEventListener("compositionupdate", (e) => {
        overlay.textContent = (e as CompositionEvent).data || "";
      });

      imeInput.addEventListener("compositionend", (e) => {
        overlay.style.display = "none";
        overlay.textContent = "";
        isComposing = false;
        const text = (e as CompositionEvent).data;
        if (text) {
          pendingCursorOffset += wcwidth(text);
          writePty(text);
        }
        imeInput.value = "";
      });

      // ── Regular text input (non-IME) ─────────────────────────
      imeInput.addEventListener("input", (e) => {
        const ie = e as InputEvent;
        if (ie.isComposing || isComposing) return;
        if (ie.data) {
          writePty(ie.data);
          imeInput.value = "";
        }
      });

      // ── Special keys ─────────────────────────────────────────
      imeInput.addEventListener("keydown", (e) => {
        if (e.isComposing || e.keyCode === 229) return;

        const seq = mapKeyToSequence(e, term);
        if (seq !== null) {
          e.preventDefault();
          if (seq.length > 0) {
            writePty(seq);
          }
          imeInput.value = "";
        }
      });

      // ── Paste ────────────────────────────────────────────────
      imeInput.addEventListener("paste", (e) => {
        e.preventDefault();
        const text = e.clipboardData?.getData("text");
        if (text) {
          writePty(text);
        }
      });

      // ── Initial fit + resize sync ────────────────────────────
      requestAnimationFrame(() => {
        fitAddon.fit();
        invoke("pty_resize", {
          tabId: ptyId,
          rows: term.rows,
          cols: term.cols,
        });
      });

      // ── PTY output (filtered by ptyId) — persists across remounts ──
      let lastCwd = "";
      let lastTitle = "";
      const unlisten = listen<{ tab_id: number; data: string }>("pty-output", (event) => {
        if (event.payload.tab_id !== ptyId) return;
        pendingCursorOffset = 0;
        let cwdChanged = false;

        // Alt-screen detection (vim, htop, etc.)
        if (event.payload.data.includes("\x1b[?1049h")) {
          altScreenRef.current?.(true);
          isAltScreenValue = true;
        }
        if (event.payload.data.includes("\x1b[?1049l")) {
          altScreenRef.current?.(false);
          isAltScreenValue = false;
        }

        // Extract CWD from OSC 7
        const match = event.payload.data.match(OSC7_REGEX);
        if (match?.[1]) {
          try {
            const cwd = decodeURIComponent(match[1]);
            if (cwd !== lastCwd) {
              lastCwd = cwd;
              cwdChangeRef.current?.(cwd);
              runningRef.current?.(false);
              isRunningValue = false;
              cwdChanged = true;
            }
          } catch { /* invalid URI */ }
        }

        // Extract title from OSC 0/2 (process name, window title)
        const titleMatch = event.payload.data.match(OSC_TITLE_REGEX);
        if (titleMatch?.[1] !== undefined) {
          const title = titleMatch[1];
          if (title !== lastTitle) {
            lastTitle = title;
            titleChangeRef.current?.(title);
          }
        }

        // SSH error detection — cancel pending toast if error found
        if (pendingSSH && isSSHError(event.payload.data)) {
          if (sshTimer) { clearTimeout(sshTimer); sshTimer = null; }
          pendingSSH = null;
        }

        term.write(event.payload.data, () => {
          // After xterm renders, update promptLength on new prompt
          if (cwdChanged) {
            promptLength = term.buffer.active.cursorX;
          }
          // Sync InputBar from xterm buffer (reads actual shell input)
          syncInputBar();
        });
      });

      const unlistenExit = listen<number>("pty-exit", (event) => {
        if (event.payload !== ptyId) return;
        term.write(`\r\n${msgRef.current}\r\n`);
      });

      // ── Build dispose function for PTY listeners ─────────────
      const disposeListeners = () => {
        unlisten.then((fn) => fn());
        unlistenExit.then((fn) => fn());
      };

      // ── Store in pool ────────────────────────────────────────
      poolEntry = {
        term, fitAddon, searchAddon, wrapper,
        imeInput, overlay,
        fakeXtermFocus, fakeXtermBlur,
        cwdChangeRef, titleChangeRef, sshDetectedRef, commandExecRef, broadcastRef, msgRef,
        inputDisplayRef, cursorPosRef, altScreenRef, runningRef,
        disposeListeners,
      };
      termPool.set(ptyId, poolEntry);
    }

    // ── Resize observer (set up on each mount) ──────────────────
    const container = containerRef.current;
    const resizeObserver = new ResizeObserver(() => {
      const e = termPool.get(ptyId);
      if (e) {
        e.fitAddon.fit();
        invoke("pty_resize", {
          tabId: ptyId,
          rows: e.term.rows,
          cols: e.term.cols,
        });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      // Detach wrapper but DON'T dispose terminal — it stays in the pool
      const e = termPool.get(ptyId);
      if (e?.wrapper.parentElement) {
        e.wrapper.remove();
      }
      // Clear component refs (they'll be re-set on next mount)
      termRef.current = null;
      fitAddonRef.current = null;
      searchAddonRef.current = null;
      imeInputRef.current = null;
      fakeXtermFocusRef.current = null;
      fakeXtermBlurRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ptyId]);

  // ── Apply config changes to existing terminal ─────────────────
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = getXtermThemeFromConfig(config);
    term.options.fontSize = config.font.size;
    term.options.fontFamily = config.font.family;
    term.options.lineHeight = config.font.lineHeight;
    // Also update composition overlay style
    const e = termPool.get(ptyId);
    if (e?.overlay) {
      e.overlay.style.color = palette.text;
      e.overlay.style.background = palette.base;
      e.overlay.style.fontSize = `${config.font.size}px`;
      e.overlay.style.fontFamily = config.font.family;
      e.overlay.style.borderBottom = `2px solid ${palette.rosewater}`;
    }
    fitAddonRef.current?.fit();
  }, [config, ptyId, palette]);

  // ── Focus & cursor: only active panel shows blinking cursor ────
  useEffect(() => {
    const imeInput = imeInputRef.current;
    const fakeXtermFocus = fakeXtermFocusRef.current;
    const fakeXtermBlur = fakeXtermBlurRef.current;

    if (!isActive || disableFocus) {
      // Blur xterm to hide cursor on inactive panels or when focus is disabled
      fakeXtermBlur?.();
      return;
    }

    if (!imeInput) return;

    // Focus immediately on activation
    imeInput.focus();
    // Show xterm cursor only in alt-screen (vim, htop) — InputBar has its own cursor
    if (isAltScreen) {
      fakeXtermFocus?.();
    } else {
      fakeXtermBlur?.();
    }

    // Re-fit in case window resized while this panel was hidden
    if (fitAddonRef.current && termRef.current) {
      fitAddonRef.current.fit();
      invoke("pty_resize", {
        tabId: ptyId,
        rows: termRef.current.rows,
        cols: termRef.current.cols,
      });
    }

    const id = setInterval(() => {
      const active = document.activeElement;
      // Don't steal focus from other UI inputs (tab rename, settings, etc.)
      if (active && active !== imeInput && (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      )) return;

      if (active !== imeInput) imeInput.focus();
      if (isAltScreen) fakeXtermFocus?.();
    }, 200);

    return () => clearInterval(id);
  }, [isActive, disableFocus, ptyId, isAltScreen]);

  return (
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <div
        ref={containerRef}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
        }}
      />
      {!isAltScreen && (
        <div
          style={{ position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 5, cursor: "text" }}
          onMouseDown={() => imeInputRef.current?.focus()}
        >
          <InputBar cells={inputCells} cursorX={inputCursorPos} isRunning={isRunning} palette={palette} config={config} />
        </div>
      )}
      {showSearch && searchAddonRef.current && (
        <SearchBar
          searchAddon={searchAddonRef.current}
          palette={palette}
          onClose={() => onCloseSearch?.()}
        />
      )}
    </div>
  );
}

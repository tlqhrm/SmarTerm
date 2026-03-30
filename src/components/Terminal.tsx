import { useEffect, useRef } from "react";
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
  promptTerm: XTerm;        // hidden offscreen xterm for prompt-mode PTY processing
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  wrapper: HTMLDivElement;
  imeInput: HTMLInputElement;
  overlay: HTMLSpanElement;
  fakeXtermFocus: () => void;
  fakeXtermBlur: () => void;
  // Refs to React-managed DOM elements (set on mount, cleared on unmount)
  inputPanelElRef: { current: HTMLDivElement | null };
  completionElRef: { current: HTMLDivElement | null };
  handleDropdownClick: (e: MouseEvent) => void;
  renderInput: () => void;
  // Mutable refs for callbacks that change between mounts
  cwdChangeRef: { current?: (cwd: string) => void };
  titleChangeRef: { current?: (title: string) => void };
  sshDetectedRef: { current?: (parsed: ParsedSSH) => void };
  commandExecRef: { current?: (command: string) => void };
  broadcastRef: { current: number[] };
  msgRef: { current: string };
  // PTY state tracking refs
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
  // Clean up promptTerm and its offscreen wrapper
  const ptWrapper = entry.promptTerm.element?.parentElement;
  entry.promptTerm.dispose();
  ptWrapper?.remove();
  entry.term.dispose();
  entry.wrapper.remove();
  termPool.delete(ptyId);
}

export function clearTerm(ptyId: number) {
  const entry = termPool.get(ptyId);
  if (!entry) return;
  entry.term.clear();
  // Ctrl+L triggers shell to redraw → \x1b[2J detected → re-pad to bottom
  invoke("pty_write", { tabId: ptyId, data: "\x0c" });
}

export default function Terminal({ tabId, panelId: _panelId, isActive, cwd: _cwd, disableFocus, broadcastPtyIds, onCwdChange, onTitleChange, onSSHDetected, onCommandExecuted, showSearch, onCloseSearch }: TerminalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputPanelRef = useRef<HTMLDivElement>(null);
  const completionDropdownRef = useRef<HTMLDivElement>(null);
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

  // ── Keep pool entry callback refs in sync ─────────────────────
  const entry = termPool.get(ptyId);
  if (entry) {
    entry.cwdChangeRef.current = onCwdChange;
    entry.titleChangeRef.current = onTitleChange;
    entry.sshDetectedRef.current = onSSHDetected;
    entry.commandExecRef.current = onCommandExecuted;
    entry.broadcastRef.current = broadcastPtyIds ?? [];
    entry.msgRef.current = processExitedMsg;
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
      poolEntry.inputPanelElRef.current = inputPanelRef.current;
      // Attach completion dropdown for this mount
      poolEntry.completionElRef.current = completionDropdownRef.current;
      if (completionDropdownRef.current) {
        completionDropdownRef.current.addEventListener("mousedown", poolEntry.handleDropdownClick);
      }

      // Re-fit after reattach
      requestAnimationFrame(() => {
        poolEntry!.fitAddon.fit();
        invoke("pty_resize", {
          tabId: ptyId,
          rows: poolEntry!.term.rows,
          cols: poolEntry!.term.cols,
        });
        poolEntry!.promptTerm.resize(poolEntry!.term.cols, poolEntry!.term.rows);
        poolEntry!.renderInput();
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
      fitAddon.fit();  // Sync fit for correct rows before padding
      term.write("\n".repeat(term.rows - 1));  // Push prompt to bottom (Warp-style)

      // ── Hidden prompt xterm (offscreen, multi-row) ────────────
      // Processes PTY output during prompt mode so main xterm
      // never sees the prompt line. Multi-row to support tab completion lists.
      const promptTermWrapper = document.createElement("div");
      promptTermWrapper.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:800px;height:600px;overflow:hidden;";
      document.body.appendChild(promptTermWrapper);

      const promptTerm = new XTerm({
        allowProposedApi: true,
        cols: term.cols,
        rows: term.rows,
        theme: getXtermThemeFromConfig(config),
      });
      promptTerm.open(promptTermWrapper);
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
      const altScreenRef: { current?: (alt: boolean) => void } = { current: undefined };
      const runningRef: { current?: (running: boolean) => void } = { current: undefined };

      // ── PTY state ────────────────────────────────────────
      let pendingSSH: ParsedSSH | null = null;
      let sshTimer: ReturnType<typeof setTimeout> | null = null;
      let isRunningValue = false;
      let isAltScreenValue = false;
      let promptLength = 0;
      // Prompt-mode interception: accumulate raw PTY data while at prompt
      let isAtPrompt = true;       // start in prompt mode (shell sends initial prompt)
      let promptRawData = "";      // raw PTY data accumulated during prompt mode
      // Auto-repeat Tab: if shell needs two Tabs, auto-send the second one
      let pendingTabTimer: ReturnType<typeof setTimeout> | null = null;
      let hadCompletionsSinceTab = false;
      let awaitingCompletionResponse = false; // suppress render while waiting for auto-Tab/y result
      let autoTabRetries = 0; // prevent infinite BEL→Tab loop (max 3)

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
      if (xtermScreen) {
        xtermScreen.style.position = "relative";
      }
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

      // ── Input panel: physically separate DOM element ───────────
      const inputPanelElRef: { current: HTMLDivElement | null } = {
        current: inputPanelRef.current,
      };
      const completionElRef: { current: HTMLDivElement | null } = {
        current: completionDropdownRef.current,
      };

      // ANSI 16-color keys matching ITheme properties
      const ANSI_KEYS = [
        "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
        "brightBlack", "brightRed", "brightGreen", "brightYellow",
        "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
      ] as const;

      const color256ToHex = (idx: number): string => {
        if (idx >= 232) {
          const g = 8 + 10 * (idx - 232);
          return `rgb(${g},${g},${g})`;
        }
        const ci = idx - 16;
        const b = ci % 6;
        const g = Math.floor(ci / 6) % 6;
        const r = Math.floor(ci / 36);
        const v = (n: number) => (n === 0 ? 0 : 55 + 40 * n);
        return `rgb(${v(r)},${v(g)},${v(b)})`;
      };

      const resolveFg = (cell: ReturnType<NonNullable<ReturnType<typeof term.buffer.active.getLine>>["getCell"]>) => {
        if (!cell) return "";
        const theme = term.options.theme as Record<string, string> | undefined;
        const defaultFg = theme?.foreground || palette.text;
        if (cell.isFgDefault()) return defaultFg;
        if (cell.isFgRGB()) {
          const v = cell.getFgColor();
          return `rgb(${(v >> 16) & 0xff},${(v >> 8) & 0xff},${v & 0xff})`;
        }
        const idx = cell.getFgColor();
        if (idx < 16) return theme?.[ANSI_KEYS[idx]] || defaultFg;
        return color256ToHex(idx);
      };

      const resolveBg = (cell: ReturnType<NonNullable<ReturnType<typeof term.buffer.active.getLine>>["getCell"]>) => {
        if (!cell || cell.isBgDefault()) return "";
        if (cell.isBgRGB()) {
          const v = cell.getBgColor();
          return `rgb(${(v >> 16) & 0xff},${(v >> 8) & 0xff},${v & 0xff})`;
        }
        const idx = cell.getBgColor();
        const theme = term.options.theme as Record<string, string> | undefined;
        if (idx < 16) return theme?.[ANSI_KEYS[idx]] || "";
        return color256ToHex(idx);
      };

      // Debounced render: coalesce rapid PTY chunks into one DOM update per frame
      let renderInputRafId = 0;
      const renderInput = () => {
        if (!renderInputRafId) {
          renderInputRafId = requestAnimationFrame(renderInputImpl);
        }
      };
      const renderInputImpl = () => {
        renderInputRafId = 0;
        const panel = inputPanelElRef.current;
        if (!panel) return;
        if (isAltScreenValue || !isAtPrompt) {
          panel.style.display = "none";
          const dd = completionElRef.current;
          if (dd) { dd.innerHTML = ""; dd.style.display = "none"; }
          return;
        }
        panel.style.display = "";

        const buf = promptTerm.buffer.active;
        const baseY = buf.baseY;
        const cursorRowAbs = baseY + buf.cursorY;

        // Scan viewport rows for content (absolute indices to handle scrollback)
        let firstRow = -1;
        let lastRow = -1;
        for (let y = baseY; y < baseY + promptTerm.rows; y++) {
          const line = buf.getLine(y);
          if (line && line.translateToString(true).trim()) {
            if (firstRow === -1) firstRow = y;
            lastRow = y;
          }
        }
        if (firstRow === -1) firstRow = cursorRowAbs;
        if (lastRow === -1) lastRow = cursorRowAbs;
        firstRow = Math.min(firstRow, cursorRowAbs);
        lastRow = Math.max(lastRow, cursorRowAbs);

        // Render helper: one row → HTML string
        const renderRow = (y: number): string => {
          const line = buf.getLine(y);
          if (!line) return "";
          const cx = (y === cursorRowAbs) ? buf.cursorX : -1;

          let lastNonEmpty = -1;
          for (let x = 0; x < promptTerm.cols; x++) {
            const c = line.getCell(x);
            if (c && c.getChars() && c.getChars() !== " ") lastNonEmpty = x;
          }
          const end = Math.max(lastNonEmpty, cx) + 1;
          if (end <= 0) return "";

          let rowHtml = "";
          for (let x = 0; x < end; x++) {
            const cell = line.getCell(x);
            if (!cell) continue;
            if (cell.getWidth() === 0) continue;

            const chars = cell.getChars() || " ";
            let fg = resolveFg(cell);
            let bg = resolveBg(cell);

            // Reverse video (used by shell for selected completion item)
            if (cell.isInverse()) {
              const theme = promptTerm.options.theme as Record<string, string> | undefined;
              const swap = fg;
              fg = bg || theme?.background || palette.base;
              bg = swap || theme?.foreground || palette.text;
            }

            let style = `color:${fg};`;
            if (bg) style += `background:${bg};`;
            if (cell.isBold()) style += "font-weight:bold;";
            if (cell.isItalic()) style += "font-style:italic;";
            if (cell.isUnderline()) style += "text-decoration:underline;";

            const esc = chars.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            if (x === cx) {
              rowHtml += `<span style="${style}" class="input-cursor">${esc}</span>`;
            } else {
              rowHtml += `<span style="${style}">${esc}</span>`;
            }
          }
          if (cx >= end) {
            const theme = promptTerm.options.theme as Record<string, string> | undefined;
            rowHtml += `<span style="color:${theme?.foreground || palette.text};" class="input-cursor"> </span>`;
          }
          return rowHtml;
        };

        // Detect completions above cursor.
        // Case 1: cursor row prefix matches original prompt (row 0) prefix.
        // Case 2: "Display all" response — original prompt scrolled out, many rows
        //         between firstRow and cursor that are completion data.
        let hasAboveCompletions = false;
        let aboveScanStart = firstRow + 1; // default: skip firstRow (original prompt)
        if (cursorRowAbs > firstRow + 1 && promptLength > 0) {
          const cursorLine = buf.getLine(cursorRowAbs);
          // Use absolute row 0 (original prompt) for prefix comparison —
          // firstRow may point to completion data when prompt scrolled out of viewport
          const row0 = buf.getLine(0);
          if (cursorLine && row0) {
            const row0Pfx = row0.translateToString(true, 0, promptLength).trimEnd();
            const cursorPfx = cursorLine.translateToString(true, 0, promptLength).trimEnd();
            if (row0Pfx === cursorPfx && row0Pfx.length > 0) {
              // Case 1: cursor is on re-displayed prompt (matches row 0)
              hasAboveCompletions = true;
            } else if (cursorRowAbs - firstRow > 2) {
              // Case 2: many rows above cursor → treat as completion output
              hasAboveCompletions = true;
              aboveScanStart = firstRow; // include firstRow (it's completion data)
            }
          }
        }

        // Completion rows: above cursor OR below cursor
        // Filter out "Display all N possibilities?" lines (shell prompt, not completions)
        const isDisplayAllLine = (y: number): boolean => {
          const line = buf.getLine(y);
          if (!line) return false;
          const text = line.translateToString(true).trim();
          if (/Display all \d+ possibilit/i.test(text)) return true;
          // Filter "y"/"n" echo line immediately after "Display all"
          if ((text === "y" || text === "n") && y > baseY) {
            const prev = buf.getLine(y - 1);
            if (prev && /Display all \d+ possibilit/i.test(prev.translateToString(true))) return true;
          }
          return false;
        };
        const completionRows: number[] = [];
        if (hasAboveCompletions) {
          for (let y = aboveScanStart; y < cursorRowAbs; y++) {
            const line = buf.getLine(y);
            if (line && line.translateToString(true).trim() && !isDisplayAllLine(y)) completionRows.push(y);
          }
        }
        for (let y = cursorRowAbs + 1; y <= lastRow; y++) {
          const line = buf.getLine(y);
          if (line && line.translateToString(true).trim() && !isDisplayAllLine(y)) completionRows.push(y);
        }

        // Parse completion rows into individual items (shell renders multi-column)
        // Collect with position info for column-major sorting
        const rawItems: { rowY: number; startX: number; html: string; text: string; isSelected: boolean }[] = [];
        for (const rowY of completionRows) {
          const cLine = buf.getLine(rowY);
          if (!cLine) continue;

          // Mark each column: content (non-space or inverse) vs gap (regular space)
          const contentMap: boolean[] = [];
          for (let x = 0; x < promptTerm.cols; x++) {
            const cell = cLine.getCell(x);
            if (!cell) { contentMap.push(false); continue; }
            if (cell.getWidth() === 0) { contentMap.push(true); continue; } // wide char right half
            const ch = cell.getChars();
            contentMap.push((!!ch && ch !== " ") || !!cell.isInverse());
          }

          // Find item ranges (content runs separated by 2+ gap columns)
          const ranges: { s: number; e: number }[] = [];
          let itemIn = false, itemS = 0, gap = 0;
          for (let x = 0; x <= promptTerm.cols; x++) {
            if (x < promptTerm.cols && contentMap[x]) {
              if (!itemIn) { itemS = x; itemIn = true; }
              gap = 0;
            } else if (itemIn) {
              gap++;
              if (gap >= 2 || x === promptTerm.cols) {
                let e = x - gap + 1;
                // Trim trailing spaces (including inverse padding)
                while (e > itemS) {
                  const c = cLine.getCell(e - 1);
                  const ch = c?.getChars();
                  if (ch && ch !== " ") break;
                  e--;
                }
                if (e > itemS) ranges.push({ s: itemS, e });
                itemIn = false; gap = 0;
              }
            }
          }

          // Render each item (use original colors, detect isInverse for selection only)
          for (const { s, e } of ranges) {
            let iHtml = "";
            let iText = "";
            let iSel = false;
            for (let x = s; x < e; x++) {
              const cell = cLine.getCell(x);
              if (!cell || cell.getWidth() === 0) continue;
              if (cell.isInverse()) iSel = true;
              const ch = cell.getChars() || " ";
              iText += ch;
              const fg = resolveFg(cell);
              let st = `color:${fg};`;
              if (cell.isBold()) st += "font-weight:bold;";
              if (cell.isItalic()) st += "font-style:italic;";
              if (cell.isUnderline()) st += "text-decoration:underline;";
              const esc = ch.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
              iHtml += `<span style="${st}">${esc}</span>`;
            }
            if (iHtml) rawItems.push({ rowY, startX: s, html: iHtml, text: iText.trim(), isSelected: iSel });
          }
        }
        // Sort column-major: by startX (column) first, then rowY (row within column)
        rawItems.sort((a, b) => a.startX - b.startX || a.rowY - b.rowY);
        const completionItems = rawItems;

        // ── Render completion dropdown (floating, separate from input panel) ──
        if (completionItems.length > 0) {
          console.log("[RENDER] completionItems:", completionItems.length, "→ dropdown immediate");
          hadCompletionsSinceTab = true;
          if (pendingTabTimer) { clearTimeout(pendingTabTimer); pendingTabTimer = null; }
        }

        // Suppress input panel while pendingTabTimer active (Tab pressed, waiting for BEL/completions)
        // Dropdown shimmer already visible — prevent raw PTY data from flashing in input panel
        if (pendingTabTimer && completionItems.length === 0) {
          console.log("[SUPPRESS] pendingTabTimer active, skip input panel");
          return;
        }

        // Suppress render while waiting for auto-Tab/y response
        // Use absolute row 0 for prompt prefix (original prompt may scroll out of viewport
        // when completion list is long, making firstRow point to completion data instead)
        const origPromptLine = buf.getLine(0);
        const origPromptPfx = origPromptLine && promptLength > 0
          ? origPromptLine.translateToString(true, 0, promptLength).trimEnd() : "";
        if (awaitingCompletionResponse) {
          if (completionItems.length === 0) { console.log("[SUPPRESS] awaiting, no items yet"); return; }
          if (isDisplayAllLine(cursorRowAbs)) { console.log("[SUPPRESS] awaiting, on DisplayAll line"); return; }
          // After "Display all" → "y": keep suppressing until re-displayed prompt detected
          if (autoTabRetries >= 99) {
            const cl = buf.getLine(cursorRowAbs);
            const reDisplayed = cl && origPromptPfx.length > 0 &&
              cl.translateToString(true, 0, promptLength).trimEnd() === origPromptPfx;
            console.log("[SUPPRESS] autoTabRetries>=99, items:", completionItems.length, "reDisplayed:", reDisplayed);
            if (!reDisplayed) return; // keep loading shimmer
          }
          console.log("[SUPPRESS] cleared → awaitingCompletionResponse = false");
          awaitingCompletionResponse = false;
        }

        const dropdown = completionElRef.current;
        if (dropdown) {
          if (completionItems.length > 0) {
            let dropHtml = `<div class="completion-scroll" style="display:inline-block;max-width:100%;background:${palette.surface1};border:1px solid ${palette.surface2};border-radius:6px;padding:4px 0;max-height:200px;overflow-y:auto;overflow-x:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.3);box-sizing:border-box;">`;
            for (const item of completionItems) {
              const bg = item.isSelected ? `background:${palette.surface2};` : "";
              const sel = item.isSelected ? ` data-selected="1"` : "";
              const escaped = item.text.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
              dropHtml += `<div class="completion-item" data-text="${escaped}"${sel} style="padding:2px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;${bg}">${item.html}</div>`;
            }
            dropHtml += `</div>`;
            dropdown.innerHTML = dropHtml;
            dropdown.style.display = "";
            // Cap padding so dropdown doesn't push off-screen (max ~40% of width)
            const maxPad = Math.min(promptLength, Math.floor(promptTerm.cols * 0.4));
            dropdown.style.paddingLeft = `${maxPad}ch`;
            // Auto-scroll to keep selected item visible
            const selEl = dropdown.querySelector("[data-selected]") as HTMLElement | null;
            if (selEl) selEl.scrollIntoView({ block: "nearest" });
          } else if (!pendingTabTimer) {
            // Only hide if not waiting for auto-Tab (keep loading shimmer visible)
            dropdown.innerHTML = "";
            dropdown.style.display = "none";
          }
        }

        // ── Render prompt/input lines ──
        // Skip input panel update if completions loading but prompt not re-displayed yet
        // (prevents raw completion text from briefly showing in the input panel)
        // Uses origPromptPfx (absolute row 0) instead of firstRow (may be scrolled-out)
        if (completionItems.length > 0 && cursorRowAbs > firstRow) {
          const cl = buf.getLine(cursorRowAbs);
          const cursorOnPrompt = cl && origPromptPfx.length > 0 &&
            cl.translateToString(true, 0, promptLength).trimEnd() === origPromptPfx;
          console.log("[GUARD] cursorOnPrompt:", cursorOnPrompt, "cursorRow:", cursorRowAbs, "firstRow:", firstRow);
          if (!cursorOnPrompt) return; // dropdown already updated, keep previous input panel
        }
        // When completions are above cursor (re-displayed prompt), only render cursor row
        const promptStart = hasAboveCompletions ? cursorRowAbs : firstRow;
        console.log("[RENDER] inputPanel, promptStart:", promptStart, "hasAboveCompletions:", hasAboveCompletions);
        let html = "";
        for (let y = promptStart; y <= cursorRowAbs; y++) {
          if (y > promptStart) html += "\n";
          html += renderRow(y);
        }
        panel.innerHTML = html;
        panel.scrollTop = panel.scrollHeight;
      };

      renderInput();

      // ── Helper: send data to PTY + broadcast targets ────────
      const sendToPty = (data: string) => {
        invoke("pty_write", { tabId: ptyId, data });
        for (const id of broadcastRef.current) {
          invoke("pty_write", { tabId: id, data });
        }
      };

      // ── Helper: read current input from promptTerm buffer ──────
      const readInputFromBuffer = (): string => {
        const buf = promptTerm.buffer.active;
        const line = buf.getLine(buf.baseY + buf.cursorY);
        if (!line) return "";
        const fullText = line.translateToString(true);
        return promptLength > 0 ? fullText.slice(promptLength) : fullText;
      };

      // ── Pass-through PTY write ──────────────────────────────
      // All keys → PTY directly
      const writePty = (data: string) => {
        // Detect Enter for command recording + running state
        if (!isAltScreenValue && (data.includes("\r") || data.includes("\n"))) {
          if (!isRunningValue && isAtPrompt) {
            const enterIdx = data.search(/[\r\n]/);
            const preEnter = data.slice(0, enterIdx);
            const bufferText = readInputFromBuffer();
            const cmd = bufferText + preEnter;

            // Replay accumulated prompt data to main xterm (for history)
            if (promptRawData) {
              term.write(promptRawData);
            }

            // Switch to running mode
            isAtPrompt = false;
            promptRawData = "";
            awaitingCompletionResponse = false;
            renderInput();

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
          }
        }

        // Ctrl+C at prompt — cancel SSH detection + replay prompt to main xterm
        if (data === "\x03" && !isRunningValue && isAtPrompt) {
          if (sshTimer) { clearTimeout(sshTimer); sshTimer = null; pendingSSH = null; }
          // Replay prompt to main xterm (shows ^C in history)
          if (promptRawData) {
            term.write(promptRawData);
          }
          isAtPrompt = false;
          promptRawData = "";
          renderInput();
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

          // Auto-repeat Tab: if no completions appear within 100ms, send Tab again
          if (seq === "\t" && isAtPrompt && !isAltScreenValue) {
            hadCompletionsSinceTab = false;
            autoTabRetries = 0;
            awaitingCompletionResponse = false; // reset stale state from previous Tab cycle
            if (pendingTabTimer) clearTimeout(pendingTabTimer);
            // Shimmer only if user has typed something (promptLength known & cursor past prompt)
            const hasInput = promptLength > 0 && promptTerm.buffer.active.cursorX > promptLength;
            const dd = completionElRef.current;
            if (hasInput && dd && dd.style.display === "none") {
              const maxPad = Math.min(promptLength, Math.floor(promptTerm.cols * 0.4));
              dd.style.paddingLeft = `${maxPad}ch`;
              dd.innerHTML = `<div style="display:inline-block;background:${palette.surface1};border:1px solid ${palette.surface2};border-radius:6px;padding:6px 14px;box-shadow:0 4px 12px rgba(0,0,0,0.3);"><span class="completion-loading" style="color:${palette.overlay1};">···</span></div>`;
              dd.style.display = "";
            }
            pendingTabTimer = setTimeout(() => {
              pendingTabTimer = null;
              if (!hadCompletionsSinceTab && isAtPrompt && !isAltScreenValue) {
                awaitingCompletionResponse = true;
                autoTabRetries++;
                sendToPty("\t");
                // No response after 200ms → clear state + shimmer
                setTimeout(() => {
                  if (awaitingCompletionResponse && !hadCompletionsSinceTab) {
                    awaitingCompletionResponse = false;
                    const dd = completionElRef.current;
                    if (dd) { dd.innerHTML = ""; dd.style.display = "none"; }
                    renderInput();
                  }
                }, 200);
              }
            }, 100);
          } else if (seq !== "\t") {
            // Non-Tab key: cancel any pending auto-Tab
            if (pendingTabTimer) { clearTimeout(pendingTabTimer); pendingTabTimer = null; }
            awaitingCompletionResponse = false;
          }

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

      // ── Click handler for completion dropdown items ──────────
      const handleDropdownClick = (e: MouseEvent) => {
        e.preventDefault(); // prevent focus loss from imeInput
        const target = (e.target as HTMLElement).closest("[data-text]") as HTMLElement | null;
        if (!target) return;
        const text = target.getAttribute("data-text");
        if (!text) return;

        // Read current partial word before cursor
        const buf = promptTerm.buffer.active;
        const line = buf.getLine(buf.baseY + buf.cursorY);
        if (!line) return;
        const fullText = line.translateToString(true);
        const beforeCursor = fullText.slice(promptLength, buf.cursorX);
        const lastSep = Math.max(beforeCursor.lastIndexOf(" "), beforeCursor.lastIndexOf("/"));
        const partial = lastSep >= 0 ? beforeCursor.slice(lastSep + 1) : beforeCursor;

        // Erase partial with backspaces, then type the selected item
        const bs = "\x7f".repeat(partial.length);
        writePty(bs + text);
      };

      // Attach click handler to completion dropdown for initial mount
      if (completionDropdownRef.current) {
        completionDropdownRef.current.addEventListener("mousedown", handleDropdownClick);
      }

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
      // Routes data to promptTerm (prompt mode) or main term (running mode).
      let lastCwd = "";
      let lastTitle = "";
      const unlisten = listen<{ tab_id: number; data: string }>("pty-output", (event) => {
        if (event.payload.tab_id !== ptyId) return;
        pendingCursorOffset = 0;
        const data = event.payload.data;

        // Alt-screen detection (vim, htop, etc.)
        if (data.includes("\x1b[?1049h")) {
          altScreenRef.current?.(true);
          isAltScreenValue = true;
          isAtPrompt = false;
          renderInput();
        }
        if (data.includes("\x1b[?1049l")) {
          altScreenRef.current?.(false);
          isAltScreenValue = false;
          // After alt-screen exit, next OSC 7 will restore prompt mode
          renderInput();
        }

        // Extract title from OSC 0/2 (process name, window title)
        const titleMatch = data.match(OSC_TITLE_REGEX);
        if (titleMatch?.[1] !== undefined) {
          const title = titleMatch[1];
          if (title !== lastTitle) {
            lastTitle = title;
            titleChangeRef.current?.(title);
          }
        }

        // SSH error detection — cancel pending toast if error found
        if (pendingSSH && isSSHError(data)) {
          if (sshTimer) { clearTimeout(sshTimer); sshTimer = null; }
          pendingSSH = null;
        }

        // Check for OSC 7 (command finished, new prompt arriving)
        const osc7Match = data.match(OSC7_REGEX);
        let cwdChanged = false;
        if (osc7Match?.[1]) {
          try {
            const cwd = decodeURIComponent(osc7Match[1]);
            if (cwd !== lastCwd) {
              lastCwd = cwd;
              cwdChangeRef.current?.(cwd);
              cwdChanged = true;
            }
          } catch { /* invalid URI */ }
          runningRef.current?.(false);
          isRunningValue = false;
        }

        if (isAltScreenValue) {
          // Alt-screen: everything goes to main xterm directly
          term.write(data, renderInput);
          return;
        }

        if (osc7Match) {
          if (isAtPrompt) {
            // Already in prompt mode (tab completion re-displayed prompt with OSC 7)
            // Don't reset — just continue writing to promptTerm
            promptRawData += data;
            promptTerm.write(data, () => {
              promptLength = promptTerm.buffer.active.cursorX;
              renderInput();
            });
            return;
          }

          // Running → prompt: command finished, split into output + new prompt
          const osc7Idx = data.indexOf(osc7Match[0]);
          const osc7End = osc7Idx + osc7Match[0].length;
          const outputPart = data.slice(0, osc7End);  // includes OSC 7
          const promptPart = data.slice(osc7End);      // new prompt after OSC 7

          // Write output part to main xterm (if running, this is command output)
          const finishSwitch = () => {
            // Switch to prompt mode
            isAtPrompt = true;
            promptRawData = "";
            // Reset promptTerm for fresh prompt line
            promptTerm.reset();
            // Send new prompt data to promptTerm
            if (promptPart) {
              promptRawData = promptPart;
              promptTerm.write(promptPart, () => {
                promptLength = promptTerm.buffer.active.cursorX;
                renderInput();
              });
            } else {
              promptLength = 0;
              renderInput();
            }
          };

          if (outputPart) {
            // Handle clear screen in output part
            const hasClear = outputPart.includes("\x1b[2J");
            if (hasClear) {
              const lastIdx = outputPart.lastIndexOf("\x1b[2J");
              let splitAt = lastIdx + 4;
              if (outputPart.slice(splitAt, splitAt + 3) === "\x1b[H") splitAt += 3;
              const clearPart = outputPart.slice(0, splitAt);
              const restPart = outputPart.slice(splitAt);
              term.write(clearPart, () => {
                term.write("\n".repeat(term.rows - 1), () => {
                  if (restPart) term.write(restPart, finishSwitch);
                  else finishSwitch();
                });
              });
            } else {
              term.write(outputPart, finishSwitch);
            }
          } else {
            finishSwitch();
          }
          return;
        }

        // No OSC 7 in this chunk
        if (isAtPrompt) {
          // Track whether this chunk contains BEL (for post-write check)
          // Trigger on: pendingTabTimer active OR already awaiting auto-response
          const hasBel = data.includes("\x07") && (pendingTabTimer != null || awaitingCompletionResponse) && autoTabRetries < 3;
          const belTimerWasActive = hasBel && pendingTabTimer != null;
          if (hasBel && pendingTabTimer) {
            clearTimeout(pendingTabTimer);
            pendingTabTimer = null;
          }

          // Prompt mode: route to hidden promptTerm only
          promptRawData += data;

          // Handle clear screen during prompt mode (Ctrl+L)
          const hasClear = data.includes("\x1b[2J");
          if (hasClear) {
            // Re-pad main xterm and reset promptTerm
            term.write("\x1b[2J\x1b[H", () => {
              term.write("\n".repeat(term.rows - 1));
            });
            promptTerm.reset();
            // Replay just the part after clear to promptTerm
            const lastIdx = data.lastIndexOf("\x1b[2J");
            let splitAt = lastIdx + 4;
            if (data.slice(splitAt, splitAt + 3) === "\x1b[H") splitAt += 3;
            const afterClear = data.slice(splitAt);
            promptRawData = afterClear;
            if (afterClear) {
              promptTerm.write(afterClear, () => {
                promptLength = promptTerm.buffer.active.cursorX;
                renderInput();
              });
            } else {
              promptLength = 0;
              renderInput();
            }
          } else {
            promptTerm.write(data, () => {
              if (cwdChanged) {
                promptLength = promptTerm.buffer.active.cursorX;
              }
              // BEL after Tab: auto-respond to show completions
              if (hasBel && isAtPrompt && !isAltScreenValue) {
                console.log("[BEL] detected, belTimerWasActive:", belTimerWasActive);
                const buf2 = promptTerm.buffer.active;
                let displayAllAsked = false;
                for (let y = buf2.baseY; y < buf2.baseY + promptTerm.rows; y++) {
                  const line = buf2.getLine(y);
                  if (line && /Display all \d+ possibilit/i.test(line.translateToString(true))) {
                    displayAllAsked = true;
                    break;
                  }
                }
                awaitingCompletionResponse = true;
                console.log("[BEL] displayAllAsked:", displayAllAsked, "belTimerWasActive:", belTimerWasActive);
                if (displayAllAsked) {
                  autoTabRetries = 99;
                  sendToPty("y");
                } else if (belTimerWasActive) {
                  // BEL arrived before timer → send Tab immediately (faster)
                  autoTabRetries++;
                  sendToPty("\t");
                }
                // else: timer already sent Tab → ignore late BEL (prevent extra Tab)
                return;
              }
              renderInput();
            });
          }
        } else {
          // Running mode: route to main xterm
          const hasClear = data.includes("\x1b[2J");
          if (hasClear) {
            const lastIdx = data.lastIndexOf("\x1b[2J");
            let splitAt = lastIdx + 4;
            if (data.slice(splitAt, splitAt + 3) === "\x1b[H") splitAt += 3;
            const clearPart = data.slice(0, splitAt);
            const restPart = data.slice(splitAt);
            term.write(clearPart, () => {
              term.write("\n".repeat(term.rows - 1), () => {
                if (restPart) term.write(restPart);
              });
            });
          } else {
            term.write(data);
          }
        }
      });

      const unlistenExit = listen<number>("pty-exit", (event) => {
        if (event.payload !== ptyId) return;
        term.write(`\r\n${msgRef.current}\r\n`);
      });

      // ── Scroll detection: hide input panel when scrolled up ──
      term.onScroll(() => {
        if (isAltScreenValue || !isAtPrompt) return;
        const panel = inputPanelElRef.current;
        if (!panel) return;
        const buf = term.buffer.active;
        const hidden = buf.viewportY !== buf.baseY;
        panel.style.display = hidden ? "none" : "";
        const dd = completionElRef.current;
        if (dd && hidden) { dd.innerHTML = ""; dd.style.display = "none"; }
      });

      // ── Build dispose function for PTY listeners ─────────────
      const disposeListeners = () => {
        if (renderInputRafId) cancelAnimationFrame(renderInputRafId);
        if (pendingTabTimer) { clearTimeout(pendingTabTimer); pendingTabTimer = null; }
        unlisten.then((fn) => fn());
        unlistenExit.then((fn) => fn());
      };

      // ── Store in pool ────────────────────────────────────────
      poolEntry = {
        term, promptTerm, fitAddon, searchAddon, wrapper,
        imeInput, overlay,
        fakeXtermFocus, fakeXtermBlur,
        inputPanelElRef, completionElRef, handleDropdownClick, renderInput,
        cwdChangeRef, titleChangeRef, sshDetectedRef, commandExecRef, broadcastRef, msgRef,
        altScreenRef, runningRef,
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
        e.promptTerm.resize(e.term.cols, e.term.rows);
        e.renderInput();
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
      if (e) e.inputPanelElRef.current = null;
      // Remove completion dropdown listener and clear ref
      if (e && completionDropdownRef.current) {
        completionDropdownRef.current.removeEventListener("mousedown", e.handleDropdownClick);
      }
      if (e) e.completionElRef.current = null;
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
    // Also update composition overlay style + promptTerm theme
    const e = termPool.get(ptyId);
    if (e?.promptTerm) {
      e.promptTerm.options.theme = getXtermThemeFromConfig(config);
    }
    if (e?.overlay) {
      e.overlay.style.color = palette.text;
      e.overlay.style.background = palette.base;
      e.overlay.style.fontSize = `${config.font.size}px`;
      e.overlay.style.fontFamily = config.font.family;
      e.overlay.style.borderBottom = `2px solid ${palette.rosewater}`;
    }
    fitAddonRef.current?.fit();
    e?.renderInput();
  }, [config, ptyId, palette]);

  // ── Focus & cursor: only active panel shows blinking cursor ────
  useEffect(() => {
    const imeInput = imeInputRef.current;
    const fakeXtermFocus = fakeXtermFocusRef.current;
    const fakeXtermBlur = fakeXtermBlurRef.current;

    if (!isActive || disableFocus) {
      fakeXtermBlur?.();
      return;
    }

    if (!imeInput) return;

    imeInput.focus();
    fakeXtermFocus?.();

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
      if (active && active !== imeInput && (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      )) return;

      if (active !== imeInput) imeInput.focus();
      fakeXtermFocus?.();
    }, 200);

    return () => clearInterval(id);
  }, [isActive, disableFocus, ptyId]);

  return (
    <div style={{ display: "flex", flexDirection: "column", position: "absolute", inset: 0 }}>
      <div ref={containerRef} style={{ flex: 1, position: "relative", overflow: "hidden", minHeight: 0 }} />
      <div style={{ position: "relative" }}>
        {/* Floating completion dropdown — positioned above input panel */}
        <div
          ref={completionDropdownRef}
          style={{
            position: "absolute",
            bottom: "100%",
            left: 0,
            right: 0,
            zIndex: 10,
            padding: "0 12px 4px",
            display: "none",
            fontFamily: config.font.family,
            fontSize: `${config.font.size}px`,
            lineHeight: `${config.font.size * config.font.lineHeight}px`,
          }}
        />
        <div
          ref={inputPanelRef}
          style={{
            background: palette.surface0,
            borderTop: `1px solid ${palette.surface2}`,
            boxShadow: "0 -4px 12px rgba(0,0,0,0.3)",
            padding: "10px 12px",
            minHeight: "42px",
            maxHeight: "20vh",
            fontFamily: config.font.family,
            fontSize: `${config.font.size}px`,
            lineHeight: `${config.font.size * config.font.lineHeight}px`,
            whiteSpace: "pre",
            overflowX: "hidden",
            overflowY: "auto",
            boxSizing: "border-box",
            borderRadius: "8px 8px 0 0",
          }}
        />
      </div>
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

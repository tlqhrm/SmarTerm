/**
 * Lightweight ANSI terminal buffer — replacement for the hidden offscreen xterm.js (promptTerm).
 *
 * Parses ANSI escape sequences and maintains a cell grid with styling attributes.
 * Designed to be a drop-in replacement for xterm.js buffer API used by renderInputImpl.
 */

import { wcwidth } from "./terminal-utils";

// ── Cell & Attribute types ───────────────────────────────────────

export type ColorMode = "default" | "palette" | "rgb";

export interface CellAttrs {
  fg: number;          // palette index or packed RGB (r<<16|g<<8|b)
  bg: number;
  fgMode: ColorMode;
  bgMode: ColorMode;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

const DEFAULT_ATTRS: CellAttrs = {
  fg: 0, bg: 0,
  fgMode: "default", bgMode: "default",
  bold: false, italic: false, underline: false, inverse: false,
};

export interface StyledCell {
  char: string;   // empty string = blank
  width: number;  // 0 = wide-char continuation, 1 = normal, 2 = wide
  fg: number;
  bg: number;
  fgMode: ColorMode;
  bgMode: ColorMode;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
}

function blankCell(): StyledCell {
  return { char: "", width: 1, ...DEFAULT_ATTRS };
}

// ── AnsiBuffer ───────────────────────────────────────────────────

export class AnsiBuffer {
  lines: StyledCell[][] = [];
  cursorX = 0;
  cursorY = 0;
  cols: number;
  rows: number;

  /** Current text attributes (set by SGR sequences) */
  private attrs: CellAttrs = { ...DEFAULT_ATTRS };

  /** Whether BEL was encountered during the last write() call */
  hadBel = false;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this._initLines();
  }

  private _initLines() {
    this.lines = [];
    for (let y = 0; y < this.rows; y++) {
      this.lines.push(this._blankLine());
    }
  }

  private _blankLine(): StyledCell[] {
    const line: StyledCell[] = [];
    for (let x = 0; x < this.cols; x++) line.push(blankCell());
    return line;
  }

  reset() {
    this.cursorX = 0;
    this.cursorY = 0;
    this.attrs = { ...DEFAULT_ATTRS };
    this._initLines();
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    // Reset buffer on resize (prompt data is transient)
    this.reset();
  }

  // ── Buffer access (xterm-compatible interface) ─────────────────

  getLine(y: number): StyledCell[] | null {
    return this.lines[y] ?? null;
  }

  translateToString(y: number, startX = 0, endX?: number): string {
    const line = this.lines[y];
    if (!line) return "";
    const end = endX ?? this.cols;
    let s = "";
    for (let x = startX; x < end && x < line.length; x++) {
      if (line[x].width === 0) continue; // skip wide-char continuation
      s += line[x].char || " ";
    }
    return s;
  }

  // ── Write (ANSI parser) ────────────────────────────────────────

  write(data: string, callback?: () => void) {
    this.hadBel = false;
    let i = 0;
    const len = data.length;

    while (i < len) {
      const ch = data[i];

      // ESC sequence
      if (ch === "\x1b" && i + 1 < len) {
        const next = data[i + 1];
        if (next === "[") {
          // CSI sequence
          i += 2;
          i = this._parseCSI(data, i);
          continue;
        }
        if (next === "]") {
          // OSC sequence — skip until BEL or ST
          i += 2;
          while (i < len) {
            if (data[i] === "\x07") { i++; break; }
            if (data[i] === "\x1b" && i + 1 < len && data[i + 1] === "\\") { i += 2; break; }
            i++;
          }
          continue;
        }
        // Other ESC sequences (ESC M = reverse index, etc.) — skip
        i += 2;
        continue;
      }

      // BEL
      if (ch === "\x07") {
        this.hadBel = true;
        i++;
        continue;
      }

      // CR
      if (ch === "\r") {
        this.cursorX = 0;
        i++;
        continue;
      }

      // LF / newline
      if (ch === "\n") {
        this._lineFeed();
        i++;
        continue;
      }

      // BS (backspace)
      if (ch === "\x08") {
        if (this.cursorX > 0) this.cursorX--;
        i++;
        continue;
      }

      // Tab
      if (ch === "\t") {
        // Advance to next tab stop (every 8 columns)
        this.cursorX = Math.min(this.cols - 1, (Math.floor(this.cursorX / 8) + 1) * 8);
        i++;
        continue;
      }

      // Skip other control chars
      if (ch.charCodeAt(0) < 0x20) {
        i++;
        continue;
      }

      // Printable character
      this._putChar(data, i);
      // Advance past the character (handle surrogate pairs)
      const cp = data.codePointAt(i)!;
      i += cp > 0xffff ? 2 : 1;
    }

    callback?.();
  }

  // ── Private: put a printable character at cursor ───────────────

  private _putChar(data: string, idx: number) {
    const cp = data.codePointAt(idx)!;
    const ch = String.fromCodePoint(cp);
    const w = wcwidth(ch);

    // Wrap if needed
    if (this.cursorX + w > this.cols) {
      this.cursorX = 0;
      this._lineFeed();
    }

    this._ensureLine(this.cursorY);
    const line = this.lines[this.cursorY];

    // Write the cell
    line[this.cursorX] = {
      char: ch, width: w,
      fg: this.attrs.fg, bg: this.attrs.bg,
      fgMode: this.attrs.fgMode, bgMode: this.attrs.bgMode,
      bold: this.attrs.bold, italic: this.attrs.italic,
      underline: this.attrs.underline, inverse: this.attrs.inverse,
    };

    // Wide char: mark next cell as continuation
    if (w === 2 && this.cursorX + 1 < this.cols) {
      line[this.cursorX + 1] = {
        char: "", width: 0,
        fg: this.attrs.fg, bg: this.attrs.bg,
        fgMode: this.attrs.fgMode, bgMode: this.attrs.bgMode,
        bold: this.attrs.bold, italic: this.attrs.italic,
        underline: this.attrs.underline, inverse: this.attrs.inverse,
      };
    }

    this.cursorX += w;
  }

  // ── Private: line feed with scroll ─────────────────────────────

  private _lineFeed() {
    this.cursorY++;
    if (this.cursorY >= this.rows) {
      // Scroll up: remove first line, add blank at bottom
      this.lines.shift();
      this.lines.push(this._blankLine());
      this.cursorY = this.rows - 1;
    }
    this._ensureLine(this.cursorY);
  }

  private _ensureLine(y: number) {
    while (this.lines.length <= y) {
      this.lines.push(this._blankLine());
    }
  }

  // ── Private: CSI parser ────────────────────────────────────────

  private _parseCSI(data: string, start: number): number {
    let i = start;
    const len = data.length;
    let paramStr = "";

    // Collect parameter bytes (0x30-0x3f: digits, semicolons, etc.)
    while (i < len) {
      const c = data.charCodeAt(i);
      if (c >= 0x30 && c <= 0x3f) {
        paramStr += data[i];
        i++;
      } else {
        break;
      }
    }

    // Final byte (0x40-0x7e)
    if (i >= len) return i;
    const cmd = data[i];
    i++;

    const params = paramStr ? paramStr.split(";").map((s) => parseInt(s, 10) || 0) : [];

    switch (cmd) {
      case "m": this._handleSGR(params); break;
      case "H": case "f": // CUP - cursor position
        this.cursorY = Math.min((params[0] || 1) - 1, this.rows - 1);
        this.cursorX = Math.min((params[1] || 1) - 1, this.cols - 1);
        break;
      case "A": // CUU - cursor up
        this.cursorY = Math.max(this.cursorY - (params[0] || 1), 0);
        break;
      case "B": // CUD - cursor down
        this.cursorY = Math.min(this.cursorY + (params[0] || 1), this.rows - 1);
        break;
      case "C": // CUF - cursor forward
        this.cursorX = Math.min(this.cursorX + (params[0] || 1), this.cols - 1);
        break;
      case "D": // CUB - cursor back
        this.cursorX = Math.max(this.cursorX - (params[0] || 1), 0);
        break;
      case "G": // CHA - cursor horizontal absolute
        this.cursorX = Math.min((params[0] || 1) - 1, this.cols - 1);
        break;
      case "J": // ED - erase in display
        this._eraseDisplay(params[0] || 0);
        break;
      case "K": // EL - erase in line
        this._eraseLine(params[0] || 0);
        break;
      case "P": // DCH - delete characters
        this._deleteChars(params[0] || 1);
        break;
      case "@": // ICH - insert characters
        this._insertChars(params[0] || 1);
        break;
      case "L": // IL - insert lines
        this._insertLines(params[0] || 1);
        break;
      case "M": // DL - delete lines
        this._deleteLines(params[0] || 1);
        break;
      case "d": // VPA - line position absolute
        this.cursorY = Math.min((params[0] || 1) - 1, this.rows - 1);
        break;
      // Ignore other CSI sequences (scrolling regions, modes, etc.)
    }

    return i;
  }

  // ── SGR (Select Graphic Rendition) ─────────────────────────────

  private _handleSGR(params: number[]) {
    if (params.length === 0) params = [0];
    let i = 0;
    while (i < params.length) {
      const p = params[i];
      switch (p) {
        case 0: // Reset
          this.attrs = { ...DEFAULT_ATTRS };
          break;
        case 1: this.attrs.bold = true; break;
        case 3: this.attrs.italic = true; break;
        case 4: this.attrs.underline = true; break;
        case 7: this.attrs.inverse = true; break;
        case 22: this.attrs.bold = false; break;
        case 23: this.attrs.italic = false; break;
        case 24: this.attrs.underline = false; break;
        case 27: this.attrs.inverse = false; break;

        // Foreground: standard 8 colors
        case 30: case 31: case 32: case 33:
        case 34: case 35: case 36: case 37:
          this.attrs.fg = p - 30;
          this.attrs.fgMode = "palette";
          break;
        case 39: // Default fg
          this.attrs.fg = 0;
          this.attrs.fgMode = "default";
          break;

        // Background: standard 8 colors
        case 40: case 41: case 42: case 43:
        case 44: case 45: case 46: case 47:
          this.attrs.bg = p - 40;
          this.attrs.bgMode = "palette";
          break;
        case 49: // Default bg
          this.attrs.bg = 0;
          this.attrs.bgMode = "default";
          break;

        // Foreground: bright 8 colors
        case 90: case 91: case 92: case 93:
        case 94: case 95: case 96: case 97:
          this.attrs.fg = p - 90 + 8;
          this.attrs.fgMode = "palette";
          break;

        // Background: bright 8 colors
        case 100: case 101: case 102: case 103:
        case 104: case 105: case 106: case 107:
          this.attrs.bg = p - 100 + 8;
          this.attrs.bgMode = "palette";
          break;

        // Extended color: 256 or RGB
        case 38: { // Fg extended
          const [mode, idx, consumed] = this._parseExtendedColor(params, i + 1);
          if (mode === "palette") { this.attrs.fg = idx; this.attrs.fgMode = "palette"; }
          else if (mode === "rgb") { this.attrs.fg = idx; this.attrs.fgMode = "rgb"; }
          i += consumed;
          break;
        }
        case 48: { // Bg extended
          const [mode, idx, consumed] = this._parseExtendedColor(params, i + 1);
          if (mode === "palette") { this.attrs.bg = idx; this.attrs.bgMode = "palette"; }
          else if (mode === "rgb") { this.attrs.bg = idx; this.attrs.bgMode = "rgb"; }
          i += consumed;
          break;
        }
      }
      i++;
    }
  }

  private _parseExtendedColor(params: number[], start: number): [ColorMode, number, number] {
    if (start >= params.length) return ["default", 0, 0];
    const type = params[start];
    if (type === 5 && start + 1 < params.length) {
      // 256-color: 38;5;N
      return ["palette", params[start + 1], 2];
    }
    if (type === 2 && start + 3 < params.length) {
      // RGB: 38;2;R;G;B
      const r = params[start + 1];
      const g = params[start + 2];
      const b = params[start + 3];
      return ["rgb", (r << 16) | (g << 8) | b, 4];
    }
    return ["default", 0, 1];
  }

  // ── Erase operations ───────────────────────────────────────────

  private _eraseDisplay(mode: number) {
    if (mode === 0) {
      // Erase below (cursor to end)
      this._eraseLine(0);
      for (let y = this.cursorY + 1; y < this.rows; y++) {
        this.lines[y] = this._blankLine();
      }
    } else if (mode === 1) {
      // Erase above (start to cursor)
      for (let y = 0; y < this.cursorY; y++) {
        this.lines[y] = this._blankLine();
      }
      this._eraseLine(1);
    } else if (mode === 2) {
      // Erase all
      this._initLines();
      this.cursorX = 0;
      this.cursorY = 0;
    }
  }

  private _eraseLine(mode: number) {
    this._ensureLine(this.cursorY);
    const line = this.lines[this.cursorY];
    if (mode === 0) {
      // Erase right (cursor to end)
      for (let x = this.cursorX; x < this.cols; x++) line[x] = blankCell();
    } else if (mode === 1) {
      // Erase left (start to cursor)
      for (let x = 0; x <= this.cursorX && x < this.cols; x++) line[x] = blankCell();
    } else if (mode === 2) {
      // Erase entire line
      for (let x = 0; x < this.cols; x++) line[x] = blankCell();
    }
  }

  private _deleteChars(n: number) {
    this._ensureLine(this.cursorY);
    const line = this.lines[this.cursorY];
    line.splice(this.cursorX, n);
    while (line.length < this.cols) line.push(blankCell());
  }

  private _insertChars(n: number) {
    this._ensureLine(this.cursorY);
    const line = this.lines[this.cursorY];
    const blanks: StyledCell[] = [];
    for (let i = 0; i < n; i++) blanks.push(blankCell());
    line.splice(this.cursorX, 0, ...blanks);
    line.length = this.cols;
  }

  private _insertLines(n: number) {
    const blanks: StyledCell[][] = [];
    for (let i = 0; i < n; i++) blanks.push(this._blankLine());
    this.lines.splice(this.cursorY, 0, ...blanks);
    this.lines.length = this.rows;
  }

  private _deleteLines(n: number) {
    this.lines.splice(this.cursorY, n);
    while (this.lines.length < this.rows) this.lines.push(this._blankLine());
  }
}

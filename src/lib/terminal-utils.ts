import type { Terminal as XTerm } from "@xterm/xterm";

/** Map keyboard events to terminal escape sequences */
export function mapKeyToSequence(
  e: KeyboardEvent,
  term: XTerm
): string | null {
  const { ctrlKey, altKey, metaKey, shiftKey, key } = e;

  if (metaKey) {
    if (key === "c") {
      const sel = term.getSelection();
      if (sel) {
        navigator.clipboard.writeText(sel);
        term.clearSelection();
        return "";
      }
      return "\x03";
    }
    if (key === "v") return null;
    if (key === "a") { term.selectAll(); return ""; }
    return null;
  }

  if (ctrlKey && !altKey) {
    if (key.length === 1) {
      const code = key.toLowerCase().charCodeAt(0);
      if (code >= 97 && code <= 122) return String.fromCharCode(code - 96);
    }
    if (key === " ") return "\x00";
    return null;
  }

  if (altKey && !ctrlKey && !metaKey && key.length === 1) {
    return "\x1b" + key;
  }

  switch (key) {
    case "Enter":     return "\r";
    case "Backspace":  return "\x7f";
    case "Tab":        return shiftKey ? "\x1b[Z" : "\t";
    case "Escape":     return "\x1b";
    case "ArrowUp":    return "\x1b[A";
    case "ArrowDown":  return "\x1b[B";
    case "ArrowRight": return "\x1b[C";
    case "ArrowLeft":  return "\x1b[D";
    case "Home":       return "\x1b[H";
    case "End":        return "\x1b[F";
    case "Delete":     return "\x1b[3~";
    case "Insert":     return "\x1b[2~";
    case "PageUp":     return "\x1b[5~";
    case "PageDown":   return "\x1b[6~";
    case "F1":  return "\x1bOP";
    case "F2":  return "\x1bOQ";
    case "F3":  return "\x1bOR";
    case "F4":  return "\x1bOS";
    case "F5":  return "\x1b[15~";
    case "F6":  return "\x1b[17~";
    case "F7":  return "\x1b[18~";
    case "F8":  return "\x1b[19~";
    case "F9":  return "\x1b[20~";
    case "F10": return "\x1b[21~";
    case "F11": return "\x1b[23~";
    case "F12": return "\x1b[24~";
  }

  if (key.length === 1 && !ctrlKey && !altKey && !metaKey) return null;
  return null;
}

/** Terminal column width of a string (CJK/Hangul = 2, others = 1) */
export function wcwidth(str: string): number {
  let w = 0;
  for (const ch of str) {
    const cp = ch.codePointAt(0)!;
    if (
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff01 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f000 && cp <= 0x1ffff) ||
      (cp >= 0x20000 && cp <= 0x2ffff) ||
      (cp >= 0x30000 && cp <= 0x3ffff)
    ) {
      w += 2;
    } else {
      w += 1;
    }
  }
  return w;
}

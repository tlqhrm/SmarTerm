import type { Terminal as XTerm } from "@xterm/xterm";
import type { AppConfig } from "../config";
import type { CatppuccinPalette } from "../theme";
import { wcwidth } from "../terminal-utils";
import { readText } from "@tauri-apps/plugin-clipboard-manager";

export interface ImeElements {
  input: HTMLInputElement;
  overlay: HTMLSpanElement;
}

/** Create the hidden IME input and composition overlay */
export function createImeElements(
  wrapper: HTMLDivElement,
  config: AppConfig,
  palette: CatppuccinPalette,
): ImeElements {
  // Hidden input for IME composition
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.setAttribute("autocorrect", "off");
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("spellcheck", "false");
  input.style.cssText = `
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
  wrapper.appendChild(input);

  // Composition overlay (shows composing text near cursor)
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

  return { input, overlay };
}

/** Update overlay styles when config/palette changes */
export function updateOverlayStyle(
  overlay: HTMLSpanElement,
  config: AppConfig,
  palette: CatppuccinPalette,
): void {
  overlay.style.color = palette.text;
  overlay.style.background = palette.base;
  overlay.style.fontSize = `${config.font.size}px`;
  overlay.style.fontFamily = config.font.family;
  overlay.style.borderBottom = `2px solid ${palette.rosewater}`;
}

/** Attach IME composition event listeners */
export function attachImeListeners(
  input: HTMLInputElement,
  overlay: HTMLSpanElement,
  term: XTerm,
  wrapper: HTMLDivElement,
  writePty: (data: string) => void,
  onBeforeWrite?: (text: string) => void,
): { isComposing: () => boolean; pendingCursorOffset: { value: number } } {
  let composing = false;
  const offsetRef = { value: 0 };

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
    overlay.style.left = ((term.buffer.active.cursorX + offsetRef.value) * w) + "px";
    overlay.style.top = (term.buffer.active.cursorY * h) + "px";
    overlay.style.height = h + "px";
    overlay.style.lineHeight = h + "px";
  };

  input.addEventListener("compositionstart", () => {
    composing = true;
    positionOverlay();
    overlay.style.display = "inline";
    overlay.textContent = "";
  });

  input.addEventListener("compositionupdate", (e) => {
    overlay.textContent = (e as CompositionEvent).data || "";
  });

  input.addEventListener("compositionend", (e) => {
    overlay.style.display = "none";
    overlay.textContent = "";
    composing = false;
    const text = (e as CompositionEvent).data;
    if (text) {
      offsetRef.value += wcwidth(text);
      onBeforeWrite?.(text);
      writePty(text);
    }
    input.value = "";
  });

  // Regular text input (non-IME)
  input.addEventListener("input", (e) => {
    const ie = e as InputEvent;
    if (ie.isComposing || composing) return;
    if (ie.data) {
      onBeforeWrite?.(ie.data);
      writePty(ie.data);
      input.value = "";
    } else if (input.value) {
      // Native paste (Edit menu) sets input.value but ie.data is null
      const val = input.value;
      onBeforeWrite?.(val);
      writePty(val);
      input.value = "";
    }
  });

  // Paste — try browser clipboardData first, fallback to Tauri plugin
  input.addEventListener("paste", (e) => {
    e.preventDefault();
    const text = e.clipboardData?.getData("text");
    if (text) {
      onBeforeWrite?.(text);
      writePty(text);
    } else {
      readText().then((t) => {
        if (t) { onBeforeWrite?.(t); writePty(t); }
      });
    }
  });

  return {
    isComposing: () => composing,
    pendingCursorOffset: offsetRef,
  };
}

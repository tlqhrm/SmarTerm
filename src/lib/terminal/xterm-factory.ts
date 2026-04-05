import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { SearchAddon } from "@xterm/addon-search";
import type { AppConfig } from "../config";
import { getXtermThemeFromConfig } from "../config";

export interface XTermKit {
  term: XTerm;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
}

export function createXTerm(config: AppConfig): XTermKit {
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

  // Block xterm's own keyboard — we use a hidden IME input instead
  term.attachCustomKeyEventHandler(() => false);

  return { term, fitAddon, searchAddon };
}

export function applyConfig(term: XTerm, config: AppConfig): void {
  term.options.theme = getXtermThemeFromConfig(config);
  term.options.fontSize = config.font.size;
  term.options.fontFamily = config.font.family;
  term.options.lineHeight = config.font.lineHeight;
}

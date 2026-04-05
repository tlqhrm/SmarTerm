import type { Terminal as XTerm } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import type { SearchAddon } from "@xterm/addon-search";
import type { AnsiBuffer } from "../ansi-parser";
import type { ParsedSSH } from "../ssh";

export interface TerminalCallbacks {
  onCwdChange?: (cwd: string) => void;
  onTitleChange?: (title: string) => void;
  onSSHDetected?: (parsed: ParsedSSH, password?: string) => void;
  onCommandExecuted?: (command: string) => void;
  onAltScreen?: (alt: boolean) => void;
  onRunning?: (running: boolean) => void;
  processExitedMsg: string;
}

export interface TerminalSession {
  ptyId: number;
  term: XTerm;
  ansiBuffer: AnsiBuffer;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  wrapper: HTMLDivElement;
  imeInput: HTMLInputElement;
  overlay: HTMLSpanElement;

  // Shared mutable state
  isAtPrompt: boolean;
  isRunning: boolean;
  isAltScreen: boolean;
  promptLength: number;
  lastExitCode: number | null;

  // Undo: snapshots of inputLine before each mutation
  undoStack: string[];
  // Self-tracked input state (immune to PTY echo latency)
  inputLine: string;
  inputCursor: number;

  // Selection anchor/head for delete/replace (shared between keyboard & mouse)
  selAnchor: { x: number; absY: number } | null;
  selHead: { x: number; absY: number } | null;

  // Pending SSH password for auto-inject on reconnect
  pendingSSHPassword?: string | null;

  // Callback refs (updated by React on each render)
  callbacks: TerminalCallbacks;
  broadcastIds: number[];

  // Focus helpers
  fakeXtermFocus: () => void;
  fakeXtermBlur: () => void;

  // PTY communication
  sendToPty(data: string): void;

  // Cleanup
  dispose(): void;
}

export const OSC7_REGEX = /\x1b\]7;file:\/\/[^/]*(\/[^\x07\x1b]*?)(?:\x07|\x1b\\)/;
export const OSC_TITLE_REGEX = /\x1b\](?:0|2);([^\x07\x1b]*?)(?:\x07|\x1b\\)/;
export const OSC133D_REGEX = /\x1b\]133;D(?:;(\d+))?(?:\x07|\x1b\\)/;

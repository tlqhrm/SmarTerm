import { listen } from "@tauri-apps/api/event";
import type { TerminalSession } from "./types";
import { OSC7_REGEX, OSC_TITLE_REGEX, OSC133D_REGEX } from "./types";
import type { ProcessTimer, SSHDetector } from "./smart-features";
import { placeCommandMark } from "./smart-features";
import { hasOSC1337, extractOSC1337Image, renderInlineImage } from "./image-handler";

/**
 * writePty: send data to PTY with state transition side effects.
 * Handles Enter (command recording), Ctrl+C, SSH detection.
 */
export function createWritePty(
  session: TerminalSession,
  processTimer: ProcessTimer,
  sshDetector: SSHDetector,
): (data: string) => void {
  return (data: string) => {
    // ── Password capture for SSH detector ──────────────────────
    if (sshDetector.state === "WAIT_PASSWORD") {
      if (data.includes("\r") || data.includes("\n")) {
        sshDetector.onPasswordSubmit(sshDetector.passwordBuffer);
      } else if (data === "\x7f" || data === "\b") {
        sshDetector.passwordBuffer = sshDetector.passwordBuffer.slice(0, -1);
      } else if (data === "\x03") {
        sshDetector.cancel();
      } else if (data.length === 1 && data.charCodeAt(0) >= 32) {
        sshDetector.passwordBuffer += data;
      }
      session.sendToPty(data);
      return;
    }

    // Detect Enter for command recording + running state
    if (!session.isAltScreen && (data.includes("\r") || data.includes("\n"))) {
      if (!session.isRunning && session.isAtPrompt) {
        const cmd = readInputFromBuffer(session);
        if (cmd.trim()) {
          session.callbacks.onCommandExecuted?.(cmd.trim());
          session.isRunning = true;
          session.isAtPrompt = false;

          sshDetector.onCommandExecuted(cmd, (parsed, password) => {
            session.callbacks.onSSHDetected?.(parsed, password);
          });

          processTimer.start();
          session.ansiBuffer.reset();
        }
      }
    }

    // Ctrl+C at prompt — cancel pending state
    if (data === "\x03" && !session.isRunning && session.isAtPrompt) {
      sshDetector.cancel();
    }

    session.sendToPty(data);
  };
}

/** Read current user input from ansiBuffer (text after prompt) */
function readInputFromBuffer(session: TerminalSession): string {
  const fullText = session.ansiBuffer.translateToString(session.ansiBuffer.cursorY).trimEnd();
  return session.promptLength > 0 ? fullText.slice(session.promptLength) : fullText;
}

/**
 * Attach PTY output and exit listeners.
 * Returns a dispose function to clean up listeners.
 */
export function attachPtyListeners(
  session: TerminalSession,
  processTimer: ProcessTimer,
  sshDetector: SSHDetector,
): () => void {
  let lastCwd = "";
  let lastTitle = "";

  const unlisten = listen<{ tab_id: number; data: string }>("pty-output", (event) => {
    if (event.payload.tab_id !== session.ptyId) return;
    let data = event.payload.data;

    // ── OSC 1337 inline image detection ─────────────────────
    if (hasOSC1337(data)) {
      const result = extractOSC1337Image(data);
      if (result) {
        data = result.cleanData;
        if (result.image.inline !== false) {
          // Write clean data first, then render image
          if (data) session.term.write(data);
          renderInlineImage(session.term, result.image);
          return; // data already written
        }
      }
    }

    // ── Alt-screen detection ──────────────────────────────────
    if (data.includes("\x1b[?1049h")) {
      session.callbacks.onAltScreen?.(true);
      session.isAltScreen = true;
      session.isAtPrompt = false;
    }
    if (data.includes("\x1b[?1049l")) {
      session.callbacks.onAltScreen?.(false);
      session.isAltScreen = false;
    }

    // ── OSC title extraction ──────────────────────────────────
    const titleMatch = data.match(OSC_TITLE_REGEX);
    if (titleMatch?.[1] !== undefined) {
      const title = titleMatch[1];
      if (title !== lastTitle) {
        lastTitle = title;
        session.callbacks.onTitleChange?.(title);
      }
    }

    // ── SSH detection (state machine) ──────────────────────────
    sshDetector.onPtyData(data);

    // Auto-inject saved password on reconnect
    if (session.pendingSSHPassword && /password\s*:/i.test(data)) {
      const pw = session.pendingSSHPassword;
      session.pendingSSHPassword = null;
      setTimeout(() => session.sendToPty(pw + "\r"), 100);
    }

    // ── OSC 133;D detection (exit code from shell integration) ──
    const osc133dMatch = data.match(OSC133D_REGEX);
    if (osc133dMatch) {
      session.lastExitCode = osc133dMatch[1] !== undefined ? parseInt(osc133dMatch[1], 10) : 0;
    }

    // ── OSC 7 detection ───────────────────────────────────────
    const osc7Match = data.match(OSC7_REGEX);
    const wasRunning = session.isRunning;

    if (osc7Match?.[1]) {
      try {
        const cwd = decodeURIComponent(osc7Match[1]);
        if (cwd !== lastCwd) {
          lastCwd = cwd;
          session.callbacks.onCwdChange?.(cwd);
        }
      } catch { /* invalid URI */ }
      session.callbacks.onRunning?.(false);
      session.isRunning = false;
      sshDetector.onOSC7();
    }

    // ── Alt-screen: direct passthrough ────────────────────────
    if (session.isAltScreen) {
      session.term.write(data);
      return;
    }

    // ── Always write to xterm ─────────────────────────────────
    session.term.write(data);

    // ── OSC 7 handling (command finished → prompt mode) ───────
    if (osc7Match) {
      if (!session.isAtPrompt) {
        session.isAtPrompt = true;
        session.ansiBuffer.reset();

        if (wasRunning) {
          processTimer.stop();
          placeCommandMark(session.term, session.lastExitCode);
          session.lastExitCode = null;
        }
      }
      // Write prompt data to ansiBuffer
      const osc7Idx = data.indexOf(osc7Match[0]);
      const osc7End = osc7Idx + osc7Match[0].length;
      const promptPart = data.slice(osc7End);
      if (promptPart) {
        session.ansiBuffer.write(promptPart, () => {
          session.promptLength = session.ansiBuffer.cursorX;
        });
      } else {
        session.promptLength = 0;
      }
      return;
    }

    // ── Prompt mode: dual-write to ansiBuffer ─────────────────
    if (session.isAtPrompt) {
      const handleClear = data.includes("\x1b[2J");

      if (handleClear) {
        session.ansiBuffer.reset();
        const lastIdx = data.lastIndexOf("\x1b[2J");
        let splitAt = lastIdx + 4;
        if (data.slice(splitAt, splitAt + 3) === "\x1b[H") splitAt += 3;
        const afterClear = data.slice(splitAt);
        if (afterClear) {
          session.ansiBuffer.write(afterClear, () => {
            session.promptLength = session.ansiBuffer.cursorX;
          });
        } else {
          session.promptLength = 0;
        }
      } else {
        session.ansiBuffer.write(data, () => {
          // Update promptLength if it's 0 — prompt data arrived in separate chunk
          if (session.promptLength === 0 && session.ansiBuffer.cursorX > 0) {
            session.promptLength = session.ansiBuffer.cursorX;
          }
        });
      }

    }
  });

  const unlistenExit = listen<number>("pty-exit", (event) => {
    if (event.payload !== session.ptyId) return;
    processTimer.stop();
    session.isRunning = false;
    session.term.write(`\r\n${session.callbacks.processExitedMsg}\r\n`);
  });

  return () => {
    unlisten.then((fn) => fn());
    unlistenExit.then((fn) => fn());
  };
}

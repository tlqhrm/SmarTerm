import type { Terminal as XTerm } from "@xterm/xterm";
import { invoke } from "@tauri-apps/api/core";
import { parseSSHCommand, isSSHError, type ParsedSSH } from "../ssh";
import type { CatppuccinPalette } from "../theme";
// ── Process Timer ─────────────────────────────────────────────

export class ProcessTimer {
  private el: HTMLSpanElement | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private startTime = 0;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private showTimer: ReturnType<typeof setTimeout> | null = null;
  notificationThreshold = 5000; // ms — configurable from outside

  constructor(private wrapper: HTMLDivElement, private palette: CatppuccinPalette) {}

  start(): void {
    this.startTime = Date.now();
    if (!this.el) {
      this.el = document.createElement("span");
      this.el.className = "process-timer";
      this.el.style.background = `${this.palette.surface1}cc`;
      this.el.style.color = this.palette.subtext0;
      this.wrapper.appendChild(this.el);
    }
    if (this.fadeTimer) { clearTimeout(this.fadeTimer); this.fadeTimer = null; }
    if (this.showTimer) { clearTimeout(this.showTimer); this.showTimer = null; }
    this.el.style.opacity = "0";
    this.el.textContent = "";
    // Delay display by 500ms — don't flash for instant commands
    this.showTimer = setTimeout(() => {
      this.showTimer = null;
      if (this.el) this.el.style.opacity = "1";
    }, 500);
    this.interval = setInterval(() => {
      const sec = Math.floor((Date.now() - this.startTime) / 1000);
      if (this.el) this.el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    }, 1000);
  }

  stop(): void {
    if (this.showTimer) { clearTimeout(this.showTimer); this.showTimer = null; }
    if (this.interval) { clearInterval(this.interval); this.interval = null; }
    const duration = Date.now() - this.startTime;
    if (duration >= this.notificationThreshold && document.hidden) {
      this.fireNotification(duration);
    }
    if (this.el) {
      if (this.el.style.opacity === "1") {
        const sec = Math.floor(duration / 1000);
        this.el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
        this.fadeTimer = setTimeout(() => {
          if (this.el) this.el.style.opacity = "0";
          this.fadeTimer = null;
        }, 3000);
      } else {
        this.el.style.opacity = "0";
        this.el.textContent = "";
      }
    }
  }

  private async fireNotification(durationMs: number): Promise<void> {
    try {
      const { isPermissionGranted, requestPermission, sendNotification } = await import("@tauri-apps/plugin-notification");
      let permitted = await isPermissionGranted();
      if (!permitted) {
        const result = await requestPermission();
        permitted = result === "granted";
      }
      if (permitted) {
        const sec = Math.floor(durationMs / 1000);
        const time = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
        sendNotification({ title: "Command completed", body: `Finished in ${time}` });
      }
    } catch { /* notification plugin may not be available */ }
  }

  dispose(): void {
    if (this.interval) clearInterval(this.interval);
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    if (this.showTimer) clearTimeout(this.showTimer);
  }
}

// ── Command Block Marks ───────────────────────────────────────

export function placeCommandMark(term: XTerm, exitCode?: number | null): void {
  try {
    const marker = term.registerMarker(0);
    if (marker) {
      const deco = term.registerDecoration({ marker, width: term.cols });
      if (deco) {
        deco.onRender((el) => {
          el.classList.add("command-mark");
          if (exitCode !== undefined && exitCode !== null) {
            el.classList.add(exitCode === 0 ? "command-mark-success" : "command-mark-error");
            if (exitCode !== 0) {
              el.dataset.exitCode = String(exitCode);
            }
          }
          el.dataset.time = new Date().toLocaleTimeString("en", {
            hour: "2-digit", minute: "2-digit", hour12: false,
          });
        });
      }
    }
  } catch { /* decoration API may fail in some states */ }
}

// ── File Path Link Provider ───────────────────────────────────

export function registerFileLinks(term: XTerm): void {
  term.registerLinkProvider({
    provideLinks(y, callback) {
      const line = term.buffer.active.getLine(y);
      if (!line) { callback(undefined); return; }
      const text = line.translateToString();
      const links: { range: { start: { x: number; y: number }; end: { x: number; y: number } }; text: string; activate: () => void }[] = [];

      const re = /(?:\/[\w.@~-]+(?:\/[\w.@~-]*)*)|(?:\.\.?\/[\w.@~/-]+)|(?:[\w.-]+\.[a-z]{1,5}:\d+(?::\d+)?)/g;
      let m;
      while ((m = re.exec(text))) {
        const startX = m.index + 1;
        const endX = m.index + m[0].length;
        const linkText = m[0];
        links.push({
          range: { start: { x: startX, y: y + 1 }, end: { x: endX, y: y + 1 } },
          text: linkText,
          activate() {
            invoke("plugin:opener|open_path", { path: linkText }).catch(() => {
              invoke("plugin:opener|reveal_item_in_dir", { path: linkText }).catch(() => {});
            });
          },
        });
      }
      callback(links.length > 0 ? links : undefined);
    },
  });
}

// ── SSH Detection (State Machine) ─────────────────────────────

export type SSHDetectorState = "IDLE" | "WAIT_AUTH" | "WAIT_PASSWORD" | "VERIFYING" | "AUTHENTICATED";

const PASSWORD_PROMPT_RE = /password\s*:/i;
const PASSPHRASE_RE = /passphrase.*:/i;
const AUTH_SUCCESS_PATTERNS = [
  /Last login:/i,
  /Welcome to/i,
  /\$\s*$/,        // shell prompt ending with $
  /#\s*$/,         // root prompt ending with #
  /%\s*$/,         // zsh prompt ending with %
];

export class SSHDetector {
  state: SSHDetectorState = "IDLE";
  private pending: ParsedSSH | null = null;
  private notifyFn: ((parsed: ParsedSSH, password?: string) => void) | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private hasOutput = false;

  /** Captured password (filled by input-router during WAIT_PASSWORD) */
  passwordBuffer = "";
  private capturedPassword: string | null = null;

  onCommandExecuted(cmd: string, notify: (parsed: ParsedSSH, password?: string) => void): void {
    const parsed = parseSSHCommand(cmd);
    if (!parsed) return;
    this.reset();
    this.pending = parsed;
    this.notifyFn = notify;
    this.state = "WAIT_AUTH";
    // Fallback: if no password prompt and no success signal within 15s → give up
    this.fallbackTimer = setTimeout(() => this.reset(), 15000);
  }

  onPtyData(data: string): void {
    if (this.state === "IDLE") return;

    // Error at any stage → cancel
    if (isSSHError(data)) {
      this.reset();
      return;
    }

    switch (this.state) {
      case "WAIT_AUTH":
        if (PASSWORD_PROMPT_RE.test(data) || PASSPHRASE_RE.test(data)) {
          this.state = "WAIT_PASSWORD";
          this.passwordBuffer = "";
        } else if (this.isAuthSuccess(data)) {
          this.state = "AUTHENTICATED";
          this.emitAndReset();
        }
        break;

      case "WAIT_PASSWORD":
        // Stay in WAIT_PASSWORD until onPasswordSubmit is called from input-router
        break;

      case "VERIFYING":
        if (this.isAuthSuccess(data)) {
          this.state = "AUTHENTICATED";
          this.emitAndReset();
        } else {
          // Track that we got output (for fallback timer)
          this.hasOutput = true;
        }
        break;
    }
  }

  /** Called from pty-router when OSC 7 is received (strong auth success signal) */
  onOSC7(): void {
    if (this.state === "WAIT_AUTH" || this.state === "VERIFYING") {
      this.state = "AUTHENTICATED";
      this.emitAndReset();
    }
  }

  /** Called from input-router when Enter is pressed during WAIT_PASSWORD */
  onPasswordSubmit(password: string): void {
    if (this.state !== "WAIT_PASSWORD") return;
    this.capturedPassword = password;
    this.state = "VERIFYING";
    this.hasOutput = false;
    // Fallback: if no clear success/error within 5s but got output → assume success
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    this.fallbackTimer = setTimeout(() => {
      if (this.state === "VERIFYING" && this.hasOutput) {
        this.state = "AUTHENTICATED";
        this.emitAndReset();
      } else {
        this.reset();
      }
    }, 5000);
  }

  cancel(): void {
    this.reset();
  }

  dispose(): void {
    this.reset();
  }

  private isAuthSuccess(data: string): boolean {
    return AUTH_SUCCESS_PATTERNS.some((p) => p.test(data));
  }

  private emitAndReset(): void {
    const parsed = this.pending;
    const notify = this.notifyFn;
    const pw = this.capturedPassword;
    this.reset();
    if (parsed && notify) {
      notify(parsed, pw ?? undefined);
    }
  }

  private reset(): void {
    this.state = "IDLE";
    this.pending = null;
    this.notifyFn = null;
    this.capturedPassword = null;
    this.passwordBuffer = "";
    this.hasOutput = false;
    if (this.fallbackTimer) { clearTimeout(this.fallbackTimer); this.fallbackTimer = null; }
  }
}

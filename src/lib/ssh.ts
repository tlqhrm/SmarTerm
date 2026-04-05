// ── SSH connection data model ─────────────────────────────────

export interface SSHConnection {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  identityFile?: string;
  group: string;
  memo?: string;
  lastConnected?: number;
  connectCount: number;
  hasPassword?: boolean;
}

export interface ParsedSSH {
  host: string;
  port: number;
  username: string;
  identityFile?: string;
}

// ── localStorage persistence ─────────────────────────────────

const STORAGE_KEY = "smarterm-ssh-connections";
const NO_ASK_KEY = "smarterm-ssh-no-ask";

export function loadConnections(): SSHConnection[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveConnections(connections: SSHConnection[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(connections));
  } catch {}
}

export function getNoAskSSH(): boolean {
  try {
    return localStorage.getItem(NO_ASK_KEY) === "true";
  } catch {
    return false;
  }
}

export function setNoAskSSH(value: boolean): void {
  try {
    localStorage.setItem(NO_ASK_KEY, String(value));
  } catch {}
}

// ── SSH command parsing ──────────────────────────────────────

export function parseSSHCommand(input: string): ParsedSSH | null {
  const trimmed = input.trim();
  // Must start with "ssh " (not sshfs, ssh-keygen, etc.)
  if (!/^ssh\s/.test(trimmed)) return null;

  const args = trimmed.split(/\s+/).slice(1);
  let host = "";
  let port = 22;
  let username = "";
  let identityFile: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-p" && i + 1 < args.length) {
      port = parseInt(args[++i]) || 22;
    } else if (arg === "-i" && i + 1 < args.length) {
      identityFile = args[++i];
    } else if (arg.startsWith("-")) {
      // SSH flags that take a value — skip the next arg
      if (/^-[bcDEeFIiJLlmOopQRSWw]$/.test(arg) && i + 1 < args.length) {
        i++;
      }
    } else if (!host) {
      const atIdx = arg.lastIndexOf("@");
      if (atIdx >= 0) {
        username = arg.substring(0, atIdx);
        host = arg.substring(atIdx + 1);
      } else {
        host = arg;
      }
    }
  }

  if (!host) return null;
  return { host, port, username, identityFile };
}

// ── Helpers ──────────────────────────────────────────────────

export function findExisting(connections: SSHConnection[], parsed: ParsedSSH): SSHConnection | undefined {
  return connections.find(
    (c) => c.host === parsed.host && c.port === parsed.port && c.username === parsed.username,
  );
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function buildSSHCommand(conn: SSHConnection): string {
  let cmd = "ssh";
  if (conn.port !== 22) cmd += ` -p ${conn.port}`;
  if (conn.identityFile) cmd += ` -i ${conn.identityFile}`;
  cmd += conn.username ? ` ${conn.username}@${conn.host}` : ` ${conn.host}`;
  return cmd;
}

// ── SSH Tunnel types ────────────────────────────────────────

export interface TunnelConfig {
  id: string;
  local_port: number;
  remote_host: string;
  remote_port: number;
  ssh_host: string;
  ssh_user?: string;
  ssh_port?: number;
  identity_file?: string;
  active: boolean;
  hasPassword?: boolean;
}

const TUNNEL_STORAGE_KEY = "smarterm-tunnels";

export function loadTunnelConfigs(): TunnelConfig[] {
  try {
    const raw = localStorage.getItem(TUNNEL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveTunnelConfigs(configs: TunnelConfig[]): void {
  try {
    localStorage.setItem(TUNNEL_STORAGE_KEY, JSON.stringify(configs));
  } catch {}
}

// ── SSH error detection from terminal output ─────────────────

const SSH_ERROR_PATTERNS = [
  /connection refused/i,
  /no route to host/i,
  /could not resolve hostname/i,
  /permission denied/i,
  /connection timed out/i,
  /connection closed by remote host/i,
  /network is unreachable/i,
  /host key verification failed/i,
];

export function isSSHError(output: string): boolean {
  return SSH_ERROR_PATTERNS.some((p) => p.test(output));
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { MessageKey } from "../lib/i18n";
import { useI18n } from "../lib/i18n";
import type { CatppuccinPalette } from "../lib/theme";
import type { SSHConnection, TunnelConfig } from "../lib/ssh";
import { buildSSHCommand, loadTunnelConfigs, saveTunnelConfigs } from "../lib/ssh";
import type { SessionBookmark } from "../lib/bookmarks";
import type { HistoryEntry, PinnedCommand } from "../lib/history";
import { searchHistory, getTopCommands } from "../lib/history";
import type { DirBookmark } from "../lib/dir-bookmarks";
import { shortenPath } from "../lib/dir-bookmarks";
import type { DirVisit } from "../lib/dir-history";
import { getFrecent, getRecent, formatRelativeTime } from "../lib/dir-history";
import type { Snippet } from "../lib/snippets";
import { extractVariables } from "../lib/snippets";
import Dropdown from "./Dropdown";

export type SidebarSection = "ssh" | "bookmarks" | "dirs" | "history";

interface SidebarProps {
  isOpen: boolean;
  isFocused: boolean;
  onFocusChange: (focused: boolean) => void;
  activeSection: SidebarSection;
  onSectionChange: (section: SidebarSection) => void;
  onClose: () => void;
  palette: CatppuccinPalette;
  // SSH
  sshConnections: SSHConnection[];
  onSSHConnect: (command: string, conn?: SSHConnection) => void;
  onSSHDelete: (id: string) => void;
  onSSHAdd: (conn: SSHConnection) => void;
  // Bookmarks
  bookmarks: SessionBookmark[];
  onBookmarkRestore: (id: string) => void;
  onBookmarkDelete: (id: string) => void;
  onBookmarkOverwrite: (id: string) => void;
  // Directory Bookmarks
  dirBookmarks: DirBookmark[];
  dirVisits: DirVisit[];
  currentCwd: string | undefined;
  onDirBookmarkNavigate: (path: string) => void;
  onDirBookmarkAdd: (path: string) => void;
  onDirBookmarkDelete: (id: string) => void;
  onDirBookmarkRename: (id: string, name: string) => void;
  // Commands (History + Pinned)
  historyEntries: HistoryEntry[];
  pinnedCommands: PinnedCommand[];
  onHistoryPaste: (command: string) => void;
  onHistoryClear: () => void;
  onPinCommand: (command: string) => void;
  onUnpinCommand: (id: string) => void;
  // Snippets
  snippets: Snippet[];
  onSnippetUse: (snippet: Snippet) => void;
  onSnippetNew: () => void;
  onSnippetDelete: (id: string) => void;
}

const SECTIONS: { key: SidebarSection; labelKey: MessageKey; icon: string }[] = [
  { key: "ssh", labelKey: "sidebar.ssh", icon: "\u{2387}" },
  { key: "bookmarks", labelKey: "sidebar.bookmarks", icon: "\u25A6" },
  { key: "dirs", labelKey: "sidebar.dirs", icon: "\u2302" },
  { key: "history", labelKey: "sidebar.commands", icon: "\u29D6" },
];

const SECTION_ORDER: SidebarSection[] = ["ssh", "bookmarks", "dirs", "history"];

export default function Sidebar({
  isOpen, isFocused, onFocusChange, activeSection, onSectionChange, onClose, palette,
  sshConnections, onSSHConnect, onSSHDelete, onSSHAdd,
  bookmarks, onBookmarkRestore, onBookmarkDelete, onBookmarkOverwrite,
  dirBookmarks, dirVisits, currentCwd, onDirBookmarkNavigate, onDirBookmarkAdd, onDirBookmarkDelete, onDirBookmarkRename,
  historyEntries, pinnedCommands, onHistoryPaste, onHistoryClear, onPinCommand, onUnpinCommand,
  snippets, onSnippetUse, onSnippetNew, onSnippetDelete,
}: SidebarProps) {
  const { messages } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);

  // ── Keyboard selection state ──────────────────────────────────
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdView, setCmdView] = useState<"pinned" | "frecent" | "recent" | "snippets">("pinned");
  const [dirView, setDirView] = useState<"pinned" | "frecent" | "recent">("pinned");

  // Flatten SSH connections in display order (grouped)
  const sshFlat = useMemo(() => {
    const groups = new Map<string, SSHConnection[]>();
    for (const conn of sshConnections) {
      const list = groups.get(conn.group) || [];
      list.push(conn);
      groups.set(conn.group, list);
    }
    return [...groups.values()].flat();
  }, [sshConnections]);

  // Commands visible items for keyboard nav
  const cmdVisibleItems = useMemo(() => {
    if (cmdView === "pinned") return pinnedCommands;
    if (cmdView === "frecent") return getTopCommands(historyEntries, 50);
    if (cmdView === "snippets") return snippets;
    const filtered = cmdQuery ? searchHistory(historyEntries, cmdQuery) : historyEntries;
    return filtered.slice(0, 200);
  }, [cmdView, pinnedCommands, historyEntries, cmdQuery, snippets]);

  // Dir visible items for keyboard nav
  const dirVisibleItems = useMemo(() => {
    if (dirView === "pinned") return dirBookmarks;
    if (dirView === "frecent") return getFrecent(dirVisits);
    return getRecent(dirVisits);
  }, [dirView, dirBookmarks, dirVisits]);

  // Item count for current section
  const itemCount = activeSection === "ssh" ? sshFlat.length
    : activeSection === "bookmarks" ? bookmarks.length
    : activeSection === "dirs" ? dirVisibleItems.length
    : cmdVisibleItems.length;

  // Reset selection on section change or query change
  useEffect(() => setSelectedIndex(0), [activeSection, cmdQuery, cmdView, dirView]);

  // Tab key cycles sections, Escape closes, ↑↓ navigates, Enter activates
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      // Escape always works to close sidebar
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      // Other keys only work when sidebar is focused
      if (!isFocused) return;
      if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        const idx = SECTION_ORDER.indexOf(activeSection);
        const next = e.shiftKey
          ? (idx - 1 + SECTION_ORDER.length) % SECTION_ORDER.length
          : (idx + 1) % SECTION_ORDER.length;
        onSectionChange(SECTION_ORDER[next]);
      } else if (e.key === "ArrowDown" && itemCount > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((i) => Math.min(i + 1, itemCount - 1));
      } else if (e.key === "ArrowUp" && itemCount > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter" && itemCount > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((cur) => {
          if (activeSection === "ssh" && cur < sshFlat.length) {
            onSSHConnect(buildSSHCommand(sshFlat[cur]) + "\r", sshFlat[cur]);
          } else if (activeSection === "bookmarks" && cur < bookmarks.length) {
            onBookmarkRestore(bookmarks[cur].id);
          } else if (activeSection === "dirs" && cur < dirVisibleItems.length) {
            onDirBookmarkNavigate((dirVisibleItems[cur] as { path: string }).path);
          } else if (activeSection === "history" && cur < cmdVisibleItems.length) {
            const item = cmdVisibleItems[cur];
            onHistoryPaste("command" in item ? (item as { command: string }).command : "");
          }
          return cur;
        });
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [isOpen, isFocused, activeSection, onSectionChange, onClose, itemCount, sshFlat, bookmarks, dirVisibleItems, cmdVisibleItems, onSSHConnect, onBookmarkRestore, onDirBookmarkNavigate, onHistoryPaste]);

  // Auto-focus sidebar when focused
  useEffect(() => {
    if (isOpen && isFocused && panelRef.current) {
      panelRef.current.focus();
    }
  }, [isOpen, isFocused]);

  // Click outside → defocus sidebar (don't close, just lose focus)
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        if (isFocused) onFocusChange(false);
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handler);
    }, 100);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handler);
    };
  }, [isOpen, isFocused, onFocusChange]);

  // Animation: mount → slide in, slide out → unmount
  const [mounted, setMounted] = useState(false);
  const [animIn, setAnimIn] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      // next frame: trigger enter animation
      const raf = requestAnimationFrame(() => setAnimIn(true));
      return () => cancelAnimationFrame(raf);
    } else {
      // trigger exit animation, then unmount
      setAnimIn(false);
      const t = setTimeout(() => setMounted(false), 180);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  if (!mounted) return null;

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      onMouseDown={() => { if (!isFocused) onFocusChange(true); }}
      style={{
        position: "absolute",
        right: 0,
        top: 0,
        width: 360,
        height: "100%",
        background: `color-mix(in srgb, ${palette.mantle} 88%, transparent)`,
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        borderLeft: `1px solid ${palette.surface0}`,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        zIndex: 100,
        boxShadow: `-6px 0 24px rgba(0,0,0,0.25)`,
        outline: "none",
        transform: animIn ? "translateX(0)" : "translateX(100%)",
        opacity: animIn ? 1 : 0,
        transition: "transform 0.15s ease-out, opacity 0.15s ease-out",
      }}
    >
      {/* Section tabs */}
      <div style={{ display: "flex", borderBottom: `1px solid ${palette.surface0}` }}>
        {SECTIONS.map((s) => {
          const active = activeSection === s.key;
          return (
            <button
              key={s.key}
              onClick={() => onSectionChange(s.key)}
              style={{
                flex: 1,
                padding: "12px 4px 10px",
                background: active ? palette.surface0 : "transparent",
                color: active ? palette.text : palette.subtext0,
                border: "none",
                borderBottom: `2px solid ${active ? palette.blue : "transparent"}`,
                cursor: "pointer",
                fontSize: 12,
                fontWeight: active ? 600 : 400,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 3,
                transition: "all 0.15s",
              }}
            >
              <span style={{ fontSize: 18 }}>{s.icon}</span>
              <span>{messages[s.labelKey]}</span>
            </button>
          );
        })}
      </div>

      {/* Content area */}
      <div
        className="sidebar-scroll"
        style={{ flex: 1, overflow: "auto", padding: "14px 16px", color: palette.subtext0, fontSize: 13 }}
      >
        {activeSection === "ssh" && (
          <>
            <SSHPanel
              connections={sshConnections}
              palette={palette}
              onConnect={onSSHConnect}
              onDelete={onSSHDelete}
              onAdd={onSSHAdd}
              selectedIndex={selectedIndex}
              onSelect={setSelectedIndex}
            />
            <TunnelPanel palette={palette} sshConnections={sshConnections} />
            <SFTPPanel palette={palette} sshConnections={sshConnections} />
          </>
        )}
        {activeSection === "bookmarks" && (
          <BookmarksPanel
            bookmarks={bookmarks}
            palette={palette}
            onRestore={onBookmarkRestore}
            onDelete={onBookmarkDelete}
            onOverwrite={onBookmarkOverwrite}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
          />
        )}
        {activeSection === "dirs" && (
          <DirBookmarksPanel
            dirBookmarks={dirBookmarks}
            dirVisits={dirVisits}
            currentCwd={currentCwd}
            palette={palette}
            onNavigate={onDirBookmarkNavigate}
            onAdd={onDirBookmarkAdd}
            onDelete={onDirBookmarkDelete}
            onRename={onDirBookmarkRename}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
            view={dirView}
            onViewChange={setDirView}
          />
        )}
        {activeSection === "history" && (
          <CommandsPanel
            entries={historyEntries}
            pinnedCommands={pinnedCommands}
            snippets={snippets}
            palette={palette}
            onPaste={onHistoryPaste}
            onClear={onHistoryClear}
            onPin={onPinCommand}
            onUnpin={onUnpinCommand}
            onSnippetUse={onSnippetUse}
            onSnippetNew={onSnippetNew}
            onSnippetDelete={onSnippetDelete}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
            query={cmdQuery}
            onQueryChange={setCmdQuery}
            view={cmdView}
            onViewChange={setCmdView}
          />
        )}
      </div>
    </div>
  );
}

// ── SSH Panel ────────────────────────────────────────────────

function SSHPanel({
  connections, palette, onConnect, onDelete, onAdd, selectedIndex, onSelect,
}: {
  connections: SSHConnection[];
  palette: CatppuccinPalette;
  onConnect: (command: string, conn?: SSHConnection) => void;
  onDelete: (id: string) => void;
  onAdd: (conn: SSHConnection) => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState("");
  const [formHost, setFormHost] = useState("");
  const [formPort, setFormPort] = useState("22");
  const [formUser, setFormUser] = useState("");
  const [formIdentity, setFormIdentity] = useState("");
  const [formGroup, setFormGroup] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [authMode, setAuthMode] = useState<"password" | "key">("password");
  const [testStatus, setTestStatus] = useState<"idle" | "testing" | "ok" | "fail">("idle");
  const [testError, setTestError] = useState("");
  const [sshKeys, setSshKeys] = useState<{ name: string; path: string; has_pub: boolean; hosts: { alias: string; hostname: string; user: string | null; port: number | null }[] }[]>([]);
  const [keyDir, setKeyDir] = useState("~/.ssh");

  // Load SSH keys when key auth mode or form shown, or dir changes
  useEffect(() => {
    if (showForm && authMode === "key") {
      const dir = keyDir === "~/.ssh" ? null : keyDir;
      invoke<typeof sshKeys>("list_ssh_keys", { dir })
        .then(setSshKeys).catch(() => setSshKeys([]));
    }
  }, [showForm, authMode, keyDir]);

  // Scroll selected into view
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const resetForm = () => {
    setFormName(""); setFormHost(""); setFormPort("22");
    setFormUser(""); setFormIdentity(""); setFormGroup("");
    setFormPassword(""); setAuthMode("password"); setShowForm(false);
    setTestStatus("idle"); setTestError(""); setKeyDir("~/.ssh");
  };

  const handleSubmit = () => {
    if (!formHost.trim()) return;
    const conn: SSHConnection = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: formName.trim() || (formUser.trim() ? `${formUser.trim()}@${formHost.trim()}` : formHost.trim()),
      host: formHost.trim(),
      port: parseInt(formPort) || 22,
      username: formUser.trim(),
      identityFile: authMode === "key" && formIdentity.trim() ? formIdentity.trim() : undefined,
      group: formGroup.trim() || "default",
      connectCount: 0,
      hasPassword: authMode === "password" && !!formPassword.trim(),
    };
    if (authMode === "password" && formPassword.trim()) {
      const account = `${conn.username}@${conn.host}:${conn.port}`;
      invoke("keychain_save", { account, password: formPassword.trim() }).catch(() => {});
    }
    onAdd(conn);
    resetForm();
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px 10px",
    borderRadius: 6,
    border: `1px solid ${palette.surface1}`,
    background: palette.mantle,
    color: palette.text,
    fontSize: 12,
    outline: "none",
    boxSizing: "border-box",
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 500,
    color: palette.subtext0,
    display: "block",
    marginBottom: 4,
  };

  const tabBtn = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: "7px 0",
    borderRadius: 5,
    border: "none",
    background: active ? palette.surface1 : "transparent",
    color: active ? palette.text : palette.surface2,
    fontSize: 11,
    fontWeight: active ? 600 : 400,
    cursor: "pointer",
    transition: "all 0.15s",
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Add button */}
      <button
        onClick={() => setShowForm(!showForm)}
        style={{
          padding: "7px 14px",
          borderRadius: 6,
          border: `1px solid ${palette.surface1}`,
          background: showForm ? palette.surface0 : "transparent",
          color: palette.blue,
          fontSize: 12,
          cursor: "pointer",
          alignSelf: "flex-start",
        }}
      >
        + {messages["ssh.add"]}
      </button>

      {/* Add form */}
      {showForm && (
        <div style={{
          padding: 14,
          borderRadius: 10,
          border: `1px solid ${palette.blue}30`,
          background: palette.mantle,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}>
          {/* Connection info */}
          <div>
            <label style={labelStyle}>{messages["ssh.host"]} *</label>
            <input value={formHost} onChange={(e) => setFormHost(e.target.value)} autoFocus placeholder="192.168.1.100" style={inputStyle} />
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <div style={{ flex: 2 }}>
              <label style={labelStyle}>{messages["ssh.username"]}</label>
              <input value={formUser} onChange={(e) => setFormUser(e.target.value)} placeholder="root" style={inputStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>{messages["ssh.port"]}</label>
              <input value={formPort} onChange={(e) => setFormPort(e.target.value)} placeholder="22" style={inputStyle} />
            </div>
          </div>

          {/* Auth mode toggle */}
          <div style={{
            display: "flex",
            gap: 2,
            padding: 2,
            borderRadius: 6,
            background: palette.surface0,
          }}>
            <button onClick={() => setAuthMode("password")} style={tabBtn(authMode === "password")}>
              {messages["ssh.authPassword"]}
            </button>
            <button onClick={() => setAuthMode("key")} style={tabBtn(authMode === "key")}>
              {messages["ssh.authKey"]}
            </button>
          </div>

          {/* Auth fields */}
          {authMode === "password" ? (
            <div>
              <label style={labelStyle}>{messages["ssh.password"]}</label>
              <input
                type="password"
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleSubmit(); }}
                style={inputStyle}
              />
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                <label style={{ ...labelStyle, margin: 0 }}>{messages["ssh.identity"]}</label>
                <div
                  onClick={async () => {
                    const home = await invoke<string>("home_dir").catch(() => "");
                    const selected = await open({
                      title: messages["ssh.selectKeyDir"] ?? "Select Key Directory",
                      defaultPath: keyDir === "~/.ssh" ? `${home}/.ssh` : keyDir,
                      multiple: false,
                      directory: true,
                    });
                    if (selected) {
                      const homePath = home + "/";
                      setKeyDir(selected.startsWith(homePath) ? "~/" + selected.slice(homePath.length) : selected);
                      setFormIdentity("");
                    }
                  }}
                  style={{
                    fontSize: 10, color: palette.blue, cursor: "pointer",
                    display: "flex", alignItems: "center", gap: 3,
                    padding: "2px 6px", borderRadius: 4,
                    background: palette.surface0,
                    border: `1px solid ${palette.surface1}`,
                  }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = palette.surface1; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = palette.surface0; }}
                >
                  <span style={{ opacity: 0.7 }}>📁</span>
                  <span>{keyDir}</span>
                </div>
              </div>
              <div className="thin-scroll" style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 160, overflowY: "auto" }}>
                {sshKeys.length === 0 && (
                  <div style={{ padding: "8px 6px", fontSize: 10, color: palette.subtext0, textAlign: "center" }}>
                    {messages["ssh.noKeys"] ?? "No keys found in this directory"}
                  </div>
                )}
                {sshKeys.map((key) => {
                  const selected = formIdentity === key.path;
                  return (
                    <div key={key.path}>
                      <div
                        onClick={() => setFormIdentity(selected ? "" : key.path)}
                        style={{
                          padding: "5px 8px",
                          borderRadius: key.hosts.length > 0 && selected ? "4px 4px 0 0" : 4,
                          border: `1px solid ${selected ? palette.blue + "80" : palette.surface1}`,
                          background: selected ? palette.blue + "15" : palette.mantle,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 6,
                        }}
                      >
                        <span style={{ fontSize: 11, color: selected ? palette.blue : palette.text, fontWeight: selected ? 600 : 400 }}>
                          {key.name}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          {key.hosts.length > 0 && (
                            <span style={{ fontSize: 9, color: palette.subtext0, opacity: 0.7 }}>{key.hosts.length} host{key.hosts.length > 1 ? "s" : ""}</span>
                          )}
                          {key.has_pub && (
                            <span style={{ fontSize: 9, color: palette.subtext0, opacity: 0.5 }}>.pub</span>
                          )}
                        </div>
                      </div>
                      {selected && key.hosts.length > 0 && (
                        <div style={{
                          border: `1px solid ${palette.blue}40`,
                          borderTop: "none",
                          borderRadius: "0 0 4px 4px",
                          background: palette.surface0,
                          padding: 4,
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                        }}>
                          {key.hosts.map((h) => (
                            <div
                              key={h.alias}
                              onClick={() => {
                                setFormHost(h.hostname);
                                if (h.user) setFormUser(h.user);
                                if (h.port) setFormPort(String(h.port));
                                setFormName(h.alias);
                              }}
                              style={{
                                padding: "4px 6px",
                                borderRadius: 3,
                                cursor: "pointer",
                                fontSize: 10,
                                color: palette.text,
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = palette.surface1; }}
                              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                            >
                              <span style={{ color: palette.blue, fontWeight: 500 }}>{h.alias}</span>
                              <span style={{ color: palette.subtext0 }}>
                                {h.user ? `${h.user}@` : ""}{h.hostname}{h.port ? `:${h.port}` : ""}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Separator */}
          <div style={{ height: 1, background: `${palette.surface1}50`, margin: "4px 0" }} />

          {/* Optional metadata */}
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>{messages["ssh.name"]}</label>
              <input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={formUser && formHost ? `${formUser}@${formHost}` : "my-server"}
                style={inputStyle}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>{messages["ssh.group"]}</label>
              <Dropdown
                value={formGroup || ""}
                options={[
                  { value: "", label: "default" },
                  ...[...new Set(connections.map((c) => c.group).filter((g) => g && g !== "default"))].map((g) => ({ value: g, label: g })),
                  { value: "__new__", label: messages["ssh.newGroup"] ?? "+ New Group", icon: "+" },
                ]}
                onChange={setFormGroup}
                palette={palette}
              />
              {formGroup === "__new__" && (
                <input
                  autoFocus
                  value=""
                  placeholder={messages["ssh.newGroupName"] ?? "Group name"}
                  onChange={(e) => setFormGroup(e.target.value)}
                  style={{ ...inputStyle, marginTop: 4 }}
                />
              )}
            </div>
          </div>

          {/* Test result */}
          {testStatus === "ok" && (
            <div style={{ padding: "5px 8px", borderRadius: 5, background: palette.green + "20", color: palette.green, fontSize: 11, textAlign: "center" }}>
              {messages["ssh.testOk"] ?? "Connection successful"}
            </div>
          )}
          {testStatus === "fail" && (
            <div style={{ padding: "5px 8px", borderRadius: 5, background: palette.red + "20", color: palette.red, fontSize: 10, wordBreak: "break-all" }}>
              {testError || (messages["ssh.testFail"] ?? "Connection failed")}
            </div>
          )}

          {/* Actions */}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
            <button onClick={async () => {
              if (!formHost.trim() || !formUser.trim()) return;
              setTestStatus("testing"); setTestError("");
              try {
                await invoke("ssh_test", {
                  host: formHost.trim(),
                  port: parseInt(formPort) || 22,
                  user: formUser.trim(),
                  password: authMode === "password" && formPassword ? formPassword : null,
                  identity: authMode === "key" && formIdentity ? formIdentity : null,
                });
                setTestStatus("ok");
              } catch (e: any) {
                setTestStatus("fail");
                setTestError(typeof e === "string" ? e : e?.message ?? "Connection failed");
              }
            }} disabled={!formHost.trim() || !formUser.trim() || testStatus === "testing"} style={{
              padding: "7px 16px", borderRadius: 6, border: `1px solid ${testStatus === "ok" ? palette.green : testStatus === "fail" ? palette.red : palette.surface2}`,
              background: "transparent",
              color: testStatus === "testing" ? palette.subtext0 : testStatus === "ok" ? palette.green : testStatus === "fail" ? palette.red : palette.text,
              fontSize: 12, cursor: formHost.trim() && formUser.trim() && testStatus !== "testing" ? "pointer" : "default",
              marginRight: "auto",
            }}>{testStatus === "testing" ? (messages["ssh.testing"] ?? "Testing...") : (messages["ssh.test"] ?? "Test")}</button>
            <button onClick={resetForm} style={{
              padding: "7px 16px", borderRadius: 6, border: `1px solid ${palette.surface1}`,
              background: "transparent", color: palette.subtext0, fontSize: 12, cursor: "pointer",
            }}>{messages["settings.cancel"]}</button>
            <button onClick={handleSubmit} disabled={!formHost.trim()} style={{
              padding: "7px 16px", borderRadius: 6, border: "none",
              background: formHost.trim() ? palette.blue : palette.surface1,
              color: palette.crust, fontSize: 12, fontWeight: 600, cursor: formHost.trim() ? "pointer" : "default",
            }}>{messages["ssh.save"]}</button>
          </div>
        </div>
      )}

      {/* Connection list */}
      {connections.length === 0 && !showForm && (
        <EmptyState message={messages["sidebar.empty.ssh"]} />
      )}
      {connections.length > 0 && (() => {
        const groups = new Map<string, SSHConnection[]>();
        for (const conn of connections) {
          const list = groups.get(conn.group) || [];
          list.push(conn);
          groups.set(conn.group, list);
        }
        let flatIdx = 0;
        return (
          <div ref={listRef} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[...groups.entries()].map(([groupName, conns]) => (
              <div key={groupName}>
                <div style={{
                  fontSize: 11, fontWeight: 600, color: palette.overlay1,
                  textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6, padding: "0 4px",
                }}>{groupName}</div>
                {conns.map((conn) => {
                  const idx = flatIdx++;
                  const label = conn.username ? `${conn.username}@${conn.host}` : conn.host;
                  const portLabel = conn.port !== 22 ? `:${conn.port}` : "";
                  const isSelected = selectedIndex === idx;
                  return (
                    <div
                      key={conn.id}
                      data-idx={idx}
                      onMouseEnter={() => onSelect(idx)}
                      style={{
                        padding: "8px 10px", borderRadius: 6,
                        background: isSelected ? palette.surface0 : "transparent",
                        borderLeft: isSelected ? `3px solid ${palette.blue}` : "3px solid transparent",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between",
                        marginBottom: 2,
                      }}
                      onClick={() => onConnect(buildSSHCommand(conn) + "\r", conn)}
                    >
                      <div>
                        <div style={{ color: palette.text, fontWeight: 500, fontSize: 13 }}>{conn.name}</div>
                        <div style={{ fontSize: 11, color: palette.subtext0, marginTop: 3 }}>
                          {label}{portLabel}
                          {conn.hasPassword && <span style={{ marginLeft: 4, opacity: 0.5 }}>🔒</span>}
                          {conn.lastConnected && (
                            <span style={{ marginLeft: 8, opacity: 0.7 }}>
                              {messages["ssh.lastConnected"].replace("{time}", formatTime(conn.lastConnected))}
                            </span>
                          )}
                        </div>
                      </div>
                      {isSelected && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onDelete(conn.id); }}
                          title={messages["ssh.delete"]}
                          style={{
                            background: "transparent", border: "none", color: palette.red,
                            cursor: "pointer", fontSize: 15, padding: "4px 6px", lineHeight: 1,
                          }}
                        >{"\u2715"}</button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        );
      })()}
    </div>
  );
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  return `${diffD}d`;
}

// ── Tunnel Panel ──────────────────────────────────────────────

function TunnelPanel({
  palette, sshConnections,
}: {
  palette: CatppuccinPalette;
  sshConnections: SSHConnection[];
}) {
  const { messages } = useI18n();
  const [tunnelConfigs, setTunnelConfigs] = useState<TunnelConfig[]>(loadTunnelConfigs);
  const [activeTunnels, setActiveTunnels] = useState<TunnelConfig[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [localPort, setLocalPort] = useState("8080");
  const [remoteHost, setRemoteHost] = useState("localhost");
  const [remotePort, setRemotePort] = useState("80");
  const [sshHost, setSshHost] = useState("");
  const [sshUser, setSshUser] = useState("");
  const [tunnelPassword, setTunnelPassword] = useState("");

  // Refresh active tunnels
  const refreshTunnels = useCallback(async () => {
    try {
      const list = await invoke<TunnelConfig[]>("tunnel_list");
      setActiveTunnels(list);
    } catch { /* */ }
  }, []);

  useEffect(() => {
    refreshTunnels();
    const interval = setInterval(refreshTunnels, 5000);
    return () => clearInterval(interval);
  }, [refreshTunnels]);

  const activeIds = new Set(activeTunnels.map((t) => t.id));

  const handleStart = async (config: TunnelConfig) => {
    try {
      let password: string | null = null;
      if (config.hasPassword) {
        password = await invoke<string | null>("keychain_get", { account: `tunnel:${config.id}` });
      }
      await invoke("tunnel_start", { config: { ...config, active: true }, password });
      await refreshTunnels();
    } catch (err) {
      console.error("Failed to start tunnel:", err);
    }
  };

  const handleStop = async (id: string) => {
    try {
      await invoke("tunnel_stop", { id });
      await refreshTunnels();
    } catch (err) {
      console.error("Failed to stop tunnel:", err);
    }
  };

  const handleAdd = () => {
    if (!sshHost.trim() || !localPort || !remotePort) return;
    const config: TunnelConfig = {
      id: `tun-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      local_port: parseInt(localPort) || 8080,
      remote_host: remoteHost || "localhost",
      remote_port: parseInt(remotePort) || 80,
      ssh_host: sshHost.trim(),
      ...(sshUser.trim() && { ssh_user: sshUser.trim() }),
      active: false,
      hasPassword: !!tunnelPassword.trim(),
    };
    if (tunnelPassword.trim()) {
      invoke("keychain_save", { account: `tunnel:${config.id}`, password: tunnelPassword.trim() }).catch(() => {});
    }
    const updated = [...tunnelConfigs, config];
    setTunnelConfigs(updated);
    saveTunnelConfigs(updated);
    setShowForm(false);
    setLocalPort("8080");
    setRemoteHost("localhost");
    setRemotePort("80");
    setSshHost("");
    setSshUser("");
    setTunnelPassword("");
  };

  const handleDelete = (id: string) => {
    if (activeIds.has(id)) {
      handleStop(id);
    }
    const deleted = tunnelConfigs.find((t) => t.id === id);
    if (deleted?.hasPassword) {
      invoke("keychain_delete", { account: `tunnel:${id}` }).catch(() => {});
    }
    const updated = tunnelConfigs.filter((t) => t.id !== id);
    setTunnelConfigs(updated);
    saveTunnelConfigs(updated);
  };

  // Pre-fill SSH host from connections
  const handleSSHSelect = (conn: SSHConnection) => {
    setSshHost(conn.host);
    setSshUser(conn.username || "");
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px 10px",
    borderRadius: 6,
    border: `1px solid ${palette.surface1}`,
    background: palette.mantle,
    color: palette.text,
    fontSize: 12,
    outline: "none",
    boxSizing: "border-box",
  };

  return (
    <div style={{ marginTop: 20, borderTop: `1px solid ${palette.surface1}30`, paddingTop: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <span style={{
          fontSize: 11,
          fontWeight: 600,
          color: palette.overlay1,
          textTransform: "uppercase",
          letterSpacing: 0.5,
        }}>
          {messages["ssh.tunnels"]}
        </span>
        <button
          onClick={() => setShowForm(!showForm)}
          style={{
            padding: "4px 10px",
            borderRadius: 5,
            border: `1px solid ${palette.surface1}`,
            background: "transparent",
            color: palette.subtext0,
            fontSize: 10,
            cursor: "pointer",
          }}
        >
          + {messages["ssh.addTunnel"]}
        </button>
      </div>

      {/* Add tunnel form */}
      {showForm && (
        <div style={{
          padding: 14,
          borderRadius: 10,
          border: `1px solid ${palette.blue}30`,
          background: palette.surface0,
          marginBottom: 10,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}>
          {/* SSH host quick-fill from saved connections */}
          {sshConnections.length > 0 && (
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {sshConnections.slice(0, 5).map((conn) => (
                <button
                  key={conn.id}
                  onClick={() => handleSSHSelect(conn)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 4,
                    border: `1px solid ${palette.surface1}`,
                    background: sshHost === conn.host ? palette.surface1 : "transparent",
                    color: palette.subtext0,
                    fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  {conn.name}
                </button>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 6 }}>
            <div style={{ flex: 2 }}>
              <label style={{ fontSize: 11, color: palette.subtext0, marginBottom: 4, display: "block" }}>SSH Host</label>
              <input value={sshHost} onChange={(e) => setSshHost(e.target.value)} placeholder="server.com" style={inputStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, color: palette.subtext0, marginBottom: 4, display: "block" }}>User</label>
              <input value={sshUser} onChange={(e) => setSshUser(e.target.value)} placeholder="root" style={inputStyle} />
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11, color: palette.subtext0, marginBottom: 4, display: "block" }}>{messages["ssh.tunnelPassword"]}</label>
            <input
              type="password"
              value={tunnelPassword}
              onChange={(e) => setTunnelPassword(e.target.value)}
              placeholder={messages["ssh.tunnelPasswordHint"]}
              style={inputStyle}
            />
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, color: palette.subtext0, marginBottom: 4, display: "block" }}>{messages["ssh.localPort"]}</label>
              <input value={localPort} onChange={(e) => setLocalPort(e.target.value)} style={inputStyle} />
            </div>
            <div style={{ flex: 2 }}>
              <label style={{ fontSize: 11, color: palette.subtext0, marginBottom: 4, display: "block" }}>{messages["ssh.remoteHost"]}</label>
              <input value={remoteHost} onChange={(e) => setRemoteHost(e.target.value)} style={inputStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, color: palette.subtext0, marginBottom: 4, display: "block" }}>{messages["ssh.remotePort"]}</label>
              <input value={remotePort} onChange={(e) => setRemotePort(e.target.value)} style={inputStyle} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 2 }}>
            <button onClick={() => setShowForm(false)} style={{
              padding: "7px 14px", borderRadius: 6, border: `1px solid ${palette.surface1}`,
              background: "transparent", color: palette.subtext0, fontSize: 12, cursor: "pointer",
            }}>
              {messages["settings.cancel"]}
            </button>
            <button
              onClick={handleAdd}
              style={{
                padding: "7px 14px",
                borderRadius: 6,
                border: "none",
                background: palette.blue,
                color: palette.crust,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {messages["ssh.addTunnel"]}
            </button>
          </div>
        </div>
      )}

      {/* Tunnel list */}
      {tunnelConfigs.length === 0 && !showForm && (
        <div style={{ fontSize: 11, color: palette.surface2, textAlign: "center", padding: 8 }}>
          {messages["ssh.tunnelEmpty"]}
        </div>
      )}

      {tunnelConfigs.map((config) => {
        const isActive = activeIds.has(config.id);
        return (
          <div
            key={config.id}
            style={{
              padding: "10px 12px",
              borderRadius: 6,
              background: palette.surface0,
              marginBottom: 6,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{
              width: 8, height: 8, borderRadius: "50%",
              background: isActive ? palette.green : palette.surface2,
              flexShrink: 0,
            }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, color: palette.text, fontWeight: 500 }}>
                :{config.local_port} → {config.remote_host}:{config.remote_port}
              </div>
              <div style={{ fontSize: 11, color: palette.subtext0, marginTop: 3 }}>
                {config.ssh_user ? `${config.ssh_user}@` : ""}{config.ssh_host}
                {config.hasPassword && <span style={{ marginLeft: 4, opacity: 0.5 }}>🔒</span>}
              </div>
            </div>
            <button
              onClick={() => isActive ? handleStop(config.id) : handleStart(config)}
              style={{
                padding: "4px 10px",
                borderRadius: 4,
                border: `1px solid ${isActive ? palette.red + "60" : palette.green + "60"}`,
                background: "transparent",
                color: isActive ? palette.red : palette.green,
                fontSize: 11,
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              {isActive ? messages["ssh.stopTunnel"] : messages["ssh.startTunnel"]}
            </button>
            <span
              onClick={() => handleDelete(config.id)}
              style={{ fontSize: 14, color: palette.surface2, cursor: "pointer", padding: "0 4px" }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = palette.red; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = palette.surface2; }}
            >
              ×
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ── SFTP Panel ───────────────────────────────────────────────

interface RemoteEntry {
  name: string;
  is_dir: boolean;
  size: number;
  permissions: string;
  modified: string;
}

function SFTPPanel({
  palette, sshConnections,
}: {
  palette: CatppuccinPalette;
  sshConnections: SSHConnection[];
}) {
  const { messages } = useI18n();
  const [selectedConn, setSelectedConn] = useState<SSHConnection | null>(null);
  const [currentPath, setCurrentPath] = useState("/");
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = useCallback(async (conn: SSHConnection, path: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke<RemoteEntry[]>("remote_ls", {
        host: conn.host,
        user: conn.username || undefined,
        port: conn.port !== 22 ? conn.port : undefined,
        path,
        identity: conn.identityFile || undefined,
      });
      setEntries(result);
      setCurrentPath(path);
    } catch (err) {
      setError(String(err));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleConnect = (conn: SSHConnection) => {
    setSelectedConn(conn);
    loadDir(conn, conn.username ? `/home/${conn.username}` : "/");
  };

  const handleNavigate = (entry: RemoteEntry) => {
    if (!entry.is_dir || !selectedConn) return;
    const newPath = currentPath === "/" ? `/${entry.name}` : `${currentPath}/${entry.name}`;
    loadDir(selectedConn, newPath);
  };

  const handleGoUp = () => {
    if (!selectedConn || currentPath === "/") return;
    const parent = currentPath.split("/").slice(0, -1).join("/") || "/";
    loadDir(selectedConn, parent);
  };

  const formatSize = (size: number): string => {
    if (size < 1024) return `${size}B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}K`;
    if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)}M`;
    return `${(size / (1024 * 1024 * 1024)).toFixed(1)}G`;
  };

  return (
    <div style={{ marginTop: 16, borderTop: `1px solid ${palette.surface1}30`, paddingTop: 12 }}>
      <span style={{
        fontSize: 11,
        fontWeight: 600,
        color: palette.overlay1,
        textTransform: "uppercase",
        letterSpacing: 0.5,
        display: "block",
        marginBottom: 8,
      }}>
        {messages["sftp.title"]}
      </span>

      {!selectedConn ? (
        <>
          {sshConnections.length === 0 ? (
            <div style={{ fontSize: 11, color: palette.surface2, textAlign: "center", padding: 8 }}>
              {messages["sftp.empty"]}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {sshConnections.map((conn) => (
                <div
                  key={conn.id}
                  onClick={() => handleConnect(conn)}
                  onMouseEnter={(e) => { e.currentTarget.style.background = palette.surface0; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                  style={{
                    padding: "5px 8px",
                    borderRadius: 4,
                    cursor: "pointer",
                    fontSize: 11,
                    color: palette.text,
                  }}
                >
                  {conn.name} ({conn.username ? `${conn.username}@` : ""}{conn.host})
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Breadcrumb / path */}
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            marginBottom: 6,
            fontSize: 10,
            color: palette.subtext0,
          }}>
            <span
              onClick={() => { setSelectedConn(null); setEntries([]); setError(null); }}
              style={{ cursor: "pointer", color: palette.blue }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.textDecoration = "underline"; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.textDecoration = "none"; }}
            >
              {selectedConn.name}
            </span>
            <span>:</span>
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {currentPath}
            </span>
          </div>

          {loading ? (
            <div style={{ fontSize: 11, color: palette.subtext0, textAlign: "center", padding: 12 }}>
              {messages["sftp.loading"]}
            </div>
          ) : error ? (
            <div style={{ fontSize: 11, color: palette.red, textAlign: "center", padding: 12 }}>
              {messages["sftp.error"]}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
              {/* Go up */}
              {currentPath !== "/" && (
                <div
                  onClick={handleGoUp}
                  onMouseEnter={(e) => { e.currentTarget.style.background = palette.surface0; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 3,
                    cursor: "pointer",
                    fontSize: 11,
                    color: palette.blue,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 10 }}>↑</span>
                  ..
                </div>
              )}

              {entries.map((entry) => (
                <div
                  key={entry.name}
                  onClick={() => handleNavigate(entry)}
                  onMouseEnter={(e) => { e.currentTarget.style.background = palette.surface0; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 3,
                    cursor: entry.is_dir ? "pointer" : "default",
                    fontSize: 11,
                    color: palette.text,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span style={{
                    fontSize: 10,
                    color: entry.is_dir ? palette.blue : palette.subtext0,
                    width: 12,
                    textAlign: "center",
                    flexShrink: 0,
                  }}>
                    {entry.is_dir ? "📁" : "📄"}
                  </span>
                  <span style={{
                    flex: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontWeight: entry.is_dir ? 500 : 400,
                    color: entry.is_dir ? palette.blue : palette.text,
                  }}>
                    {entry.name}
                  </span>
                  {!entry.is_dir && (
                    <span style={{ fontSize: 9, color: palette.surface2, flexShrink: 0 }}>
                      {formatSize(entry.size)}
                    </span>
                  )}
                </div>
              ))}

              {entries.length === 0 && (
                <div style={{ fontSize: 11, color: palette.surface2, textAlign: "center", padding: 8 }}>
                  Empty
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Bookmarks Panel ──────────────────────────────────────────

function BookmarksPanel({
  bookmarks, palette, onRestore, onDelete, onOverwrite, selectedIndex, onSelect,
}: {
  bookmarks: SessionBookmark[];
  palette: CatppuccinPalette;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
  onOverwrite: (id: string) => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
}) {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  if (bookmarks.length === 0) {
    return <EmptyState message={messages["sidebar.empty.bookmarks"]} />;
  }

  return (
    <div ref={listRef} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {bookmarks.map((bm, i) => {
        const isSelected = selectedIndex === i;
        return (
          <div
            key={bm.id}
            data-idx={i}
            onMouseEnter={() => onSelect(i)}
            style={{
              padding: "6px 8px",
              borderRadius: 4,
              background: isSelected ? palette.surface0 : "transparent",
              borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
              cursor: "pointer",
            }}
            onClick={() => onRestore(bm.id)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ color: palette.text, fontWeight: 500 }}>{bm.name}</div>
              {isSelected && (
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    onClick={(e) => { e.stopPropagation(); onOverwrite(bm.id); }}
                    title={messages["bookmark.overwrite"]}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: palette.yellow,
                      cursor: "pointer",
                      fontSize: 12,
                      padding: "2px 4px",
                      lineHeight: 1,
                    }}
                  >
                    {"\u21BB"}
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); onDelete(bm.id); }}
                    title={messages["bookmark.delete"]}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: palette.red,
                      cursor: "pointer",
                      fontSize: 12,
                      padding: "2px 4px",
                      lineHeight: 1,
                    }}
                  >
                    {"\u2715"}
                  </button>
                </div>
              )}
            </div>
            <div style={{ fontSize: 11, color: palette.subtext0, marginTop: 2 }}>
              {messages["bookmark.tabs"].replace("{n}", String(bm.snapshot.tabs.length))}
              <span style={{ marginLeft: 8, opacity: 0.7 }}>
                {messages["bookmark.created"].replace("{time}", formatTime(bm.createdAt))}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Directory Bookmarks Panel ────────────────────────────────

type DirViewMode = "pinned" | "frecent" | "recent";

function DirBookmarksPanel({
  dirBookmarks, dirVisits, currentCwd, palette,
  onNavigate, onAdd, onDelete, onRename,
  selectedIndex, onSelect,
  view, onViewChange,
}: {
  dirBookmarks: DirBookmark[];
  dirVisits: DirVisit[];
  currentCwd: string | undefined;
  palette: CatppuccinPalette;
  onNavigate: (path: string) => void;
  onAdd: (path: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
  view: DirViewMode;
  onViewChange: (v: DirViewMode) => void;
}) {
  const { messages, locale } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const alreadyBookmarked = currentCwd ? dirBookmarks.some((b) => b.path === currentCwd) : false;
  const bookmarkedPaths = useMemo(() => new Set(dirBookmarks.map((b) => b.path)), [dirBookmarks]);
  const lang = (locale === "ko" || locale === "system" && navigator.language.startsWith("ko")) ? "ko" : "en";

  const frecentItems = useMemo(() => getFrecent(dirVisits), [dirVisits]);
  const recentItems = useMemo(() => getRecent(dirVisits), [dirVisits]);

  const commitRename = (id: string) => {
    const trimmed = editName.trim();
    if (trimmed && trimmed !== dirBookmarks.find((b) => b.id === id)?.name) {
      onRename(id, trimmed);
    }
    setEditingId(null);
  };

  const viewButtons: { key: DirViewMode; labelKey: "dirs.pinned" | "dirs.frecent" | "dirs.recent" }[] = [
    { key: "pinned", labelKey: "dirs.pinned" },
    { key: "frecent", labelKey: "dirs.frecent" },
    { key: "recent", labelKey: "dirs.recent" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      {/* Add current directory button */}
      <button
        disabled={!currentCwd || alreadyBookmarked}
        onClick={() => currentCwd && onAdd(currentCwd)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 8px",
          background: palette.surface0,
          border: `1px solid ${palette.surface1}`,
          borderRadius: 4,
          color: !currentCwd || alreadyBookmarked ? palette.overlay0 : palette.text,
          cursor: !currentCwd || alreadyBookmarked ? "default" : "pointer",
          fontSize: 12,
          opacity: !currentCwd || alreadyBookmarked ? 0.6 : 1,
          width: "100%",
          boxSizing: "border-box",
          textAlign: "left",
        }}
      >
        <span style={{ fontSize: 14 }}>{"\u002B"}</span>
        <span>
          {alreadyBookmarked
            ? messages["dirBookmark.alreadyBookmarked"]
            : messages["dirBookmark.addCurrent"]}
        </span>
        {currentCwd && (
          <span style={{
            marginLeft: "auto",
            fontSize: 10,
            color: palette.overlay0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: 120,
          }}>
            {shortenPath(currentCwd)}
          </span>
        )}
      </button>

      {/* View toggle */}
      <div style={{ display: "flex", gap: 4 }}>
        {viewButtons.map((vb) => (
          <button
            key={vb.key}
            onClick={() => onViewChange(vb.key)}
            style={{
              flex: 1,
              padding: "4px 8px",
              fontSize: 11,
              fontWeight: view === vb.key ? 600 : 400,
              background: view === vb.key ? palette.surface0 : "transparent",
              color: view === vb.key ? palette.text : palette.subtext0,
              border: `1px solid ${view === vb.key ? palette.blue : palette.surface1}`,
              borderRadius: 4,
              cursor: "pointer",
            }}
          >
            {messages[vb.labelKey]}
          </button>
        ))}
      </div>

      {/* List */}
      <div ref={listRef} className="thin-scroll" style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
        {view === "pinned" ? (
          dirBookmarks.length === 0 ? (
            <EmptyState message={messages["sidebar.empty.dirs"]} />
          ) : (
            dirBookmarks.map((bm, i) => {
              const isSelected = selectedIndex === i;
              const isEditing = editingId === bm.id;
              return (
                <div
                  key={bm.id}
                  data-idx={i}
                  onMouseEnter={() => onSelect(i)}
                  onClick={() => { if (!isEditing) onNavigate(bm.path); }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingId(bm.id);
                    setEditName(bm.name);
                  }}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 4,
                    background: isSelected ? palette.surface0 : "transparent",
                    borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                    cursor: isEditing ? "text" : "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    {isEditing ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => commitRename(bm.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(bm.id);
                          if (e.key === "Escape") setEditingId(null);
                          e.stopPropagation();
                        }}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          background: palette.surface1,
                          border: `1px solid ${palette.blue}`,
                          borderRadius: 3,
                          padding: "2px 4px",
                          color: palette.text,
                          fontSize: 12,
                          fontWeight: 500,
                          outline: "none",
                          flex: 1,
                          minWidth: 0,
                        }}
                      />
                    ) : (
                      <div style={{ color: palette.text, fontWeight: 500, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {bm.name}
                      </div>
                    )}
                    {isSelected && !isEditing && (
                      <button
                        onClick={(e) => { e.stopPropagation(); onDelete(bm.id); }}
                        title={messages["bookmark.delete"]}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: palette.red,
                          cursor: "pointer",
                          fontSize: 14,
                          padding: "2px 4px",
                          lineHeight: 1,
                          flexShrink: 0,
                        }}
                      >
                        {"\u2715"}
                      </button>
                    )}
                  </div>
                  <div style={{
                    fontSize: 11,
                    color: palette.overlay0,
                    marginTop: 2,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}>
                    {shortenPath(bm.path)}
                  </div>
                </div>
              );
            })
          )
        ) : (
          // Frecent / Recent views
          (() => {
            const items = view === "frecent" ? frecentItems : recentItems;
            if (items.length === 0) {
              return <EmptyState message={messages["sidebar.empty.dirHistory"]} />;
            }
            return items.map((visit, i) => {
              const isSelected = selectedIndex === i;
              const isPinned = bookmarkedPaths.has(visit.path);
              return (
                <div
                  key={visit.path}
                  data-idx={i}
                  onMouseEnter={() => onSelect(i)}
                  onClick={() => onNavigate(visit.path)}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 4,
                    background: isSelected ? palette.surface0 : "transparent",
                    borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                    cursor: "pointer",
                  }}
                >
                  <div style={{
                    color: palette.text,
                    fontWeight: 500,
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}>
                    {isPinned && <span style={{ color: palette.yellow, fontSize: 11, flexShrink: 0 }}>{"\u2605"}</span>}
                    {shortenPath(visit.path)}
                  </div>
                  <div style={{ fontSize: 10, color: palette.overlay0, marginTop: 2, display: "flex", gap: 8 }}>
                    <span>{messages["dirs.visits"].replace("{n}", String(visit.visitCount))}</span>
                    <span>{formatRelativeTime(visit.lastVisited, lang)}</span>
                  </div>
                </div>
              );
            });
          })()
        )}
      </div>
    </div>
  );
}

// ── Commands Panel ────────────────────────────────────────────

type CmdViewMode = "pinned" | "frecent" | "recent" | "snippets";

function CommandsPanel({
  entries, pinnedCommands, snippets, palette, onPaste, onClear, onPin, onUnpin,
  onSnippetUse, onSnippetNew, onSnippetDelete,
  selectedIndex, onSelect,
  query, onQueryChange,
  view, onViewChange,
}: {
  entries: HistoryEntry[];
  pinnedCommands: PinnedCommand[];
  snippets: Snippet[];
  palette: CatppuccinPalette;
  onPaste: (command: string) => void;
  onClear: () => void;
  onPin: (command: string) => void;
  onUnpin: (id: string) => void;
  onSnippetUse: (snippet: Snippet) => void;
  onSnippetNew: () => void;
  onSnippetDelete: (id: string) => void;
  selectedIndex: number;
  onSelect: (index: number) => void;
  query: string;
  onQueryChange: (q: string) => void;
  view: CmdViewMode;
  onViewChange: (v: CmdViewMode) => void;
}) {
  const { messages } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const pinnedSet = useMemo(() => new Set(pinnedCommands.map((p) => p.command)), [pinnedCommands]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector(`[data-idx="${selectedIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const viewButtons: { key: CmdViewMode; labelKey: "commands.pinned" | "commands.frecent" | "commands.recent" | "snippets.title" }[] = [
    { key: "pinned", labelKey: "commands.pinned" },
    { key: "frecent", labelKey: "commands.frecent" },
    { key: "recent", labelKey: "commands.recent" },
    { key: "snippets", labelKey: "snippets.title" },
  ];

  const topCommands = useMemo(() => getTopCommands(entries, 50), [entries]);
  const filtered = query ? searchHistory(entries, query) : entries;
  const recentItems = filtered.slice(0, 200);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      {/* View toggle */}
      <div style={{ display: "flex", gap: 4 }}>
        {viewButtons.map((vb) => (
          <button
            key={vb.key}
            onClick={() => onViewChange(vb.key)}
            style={{
              flex: 1,
              padding: "4px 8px",
              fontSize: 11,
              fontWeight: view === vb.key ? 600 : 400,
              background: view === vb.key ? palette.surface0 : "transparent",
              color: view === vb.key ? palette.text : palette.subtext0,
              border: `1px solid ${view === vb.key ? palette.blue : palette.surface1}`,
              borderRadius: 4,
              cursor: "pointer",
            }}
          >
            {messages[vb.labelKey]}
          </button>
        ))}
        <button
          onClick={onClear}
          title={messages["commands.clear"]}
          style={{
            padding: "4px 8px",
            fontSize: 11,
            background: "transparent",
            color: palette.red,
            border: `1px solid ${palette.surface1}`,
            borderRadius: 4,
            cursor: "pointer",
          }}
        >
          {"\u2715"}
        </button>
      </div>

      {/* Search (only for recent view) */}
      {view === "recent" && (
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={messages["commands.searchPlaceholder"]}
          style={{
            background: palette.surface0,
            border: `1px solid ${palette.surface1}`,
            borderRadius: 4,
            padding: "6px 8px",
            color: palette.text,
            fontSize: 12,
            outline: "none",
            width: "100%",
            boxSizing: "border-box",
          }}
          onFocus={(e) => { e.target.style.borderColor = palette.blue; }}
          onBlur={(e) => { e.target.style.borderColor = palette.surface1; }}
        />
      )}

      {/* List */}
      <div ref={listRef} className="thin-scroll" style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
        {view === "pinned" ? (
          pinnedCommands.length === 0 ? (
            <EmptyState message={messages["sidebar.empty.pinnedCommands"]} />
          ) : (
            pinnedCommands.map((pc, i) => {
              const isSelected = selectedIndex === i;
              return (
                <div
                  key={pc.id}
                  data-idx={i}
                  onMouseEnter={() => onSelect(i)}
                  onClick={() => onPaste(pc.command)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 4,
                    background: isSelected ? palette.surface0 : "transparent",
                    borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{
                    color: palette.text,
                    fontSize: 12,
                    fontFamily: "monospace",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    flex: 1,
                    minWidth: 0,
                  }}>
                    {pc.command}
                  </div>
                  {isSelected && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onUnpin(pc.id); }}
                      style={{
                        background: "transparent",
                        border: "none",
                        color: palette.red,
                        cursor: "pointer",
                        fontSize: 14,
                        padding: "2px 4px",
                        lineHeight: 1,
                        flexShrink: 0,
                      }}
                    >
                      {"\u2715"}
                    </button>
                  )}
                </div>
              );
            })
          )
        ) : view === "frecent" ? (
          topCommands.length === 0 ? (
            <EmptyState message={messages["sidebar.empty.commands"]} />
          ) : (
            topCommands.map((tc, i) => {
              const isSelected = selectedIndex === i;
              const isPinned = pinnedSet.has(tc.command);
              return (
                <div
                  key={tc.command}
                  data-idx={i}
                  onClick={() => onPaste(tc.command)}
                  onMouseEnter={() => onSelect(i)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 4,
                    background: isSelected ? palette.surface0 : "transparent",
                    borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{
                      color: palette.text,
                      fontSize: 12,
                      fontFamily: "monospace",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      flex: 1,
                      minWidth: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                    }}>
                      {isPinned && <span style={{ color: palette.yellow, fontSize: 11, flexShrink: 0 }}>{"\u2605"}</span>}
                      {tc.command}
                    </div>
                    {isSelected && !isPinned && (
                      <button
                        onClick={(e) => { e.stopPropagation(); onPin(tc.command); }}
                        title="Pin"
                        style={{
                          background: "transparent",
                          border: "none",
                          color: palette.subtext0,
                          cursor: "pointer",
                          fontSize: 12,
                          padding: "2px 4px",
                          lineHeight: 1,
                          flexShrink: 0,
                        }}
                      >
                        {"\u2606"}
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: palette.overlay0, marginTop: 1, display: "flex", gap: 8 }}>
                    <span>{messages["commands.count"].replace("{n}", String(tc.count))}</span>
                    <span>{messages["commands.lastUsed"].replace("{time}", formatTime(tc.lastUsed))}</span>
                  </div>
                </div>
              );
            })
          )
        ) : view === "snippets" ? (
          <>
            <button
              onClick={onSnippetNew}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 8px",
                marginBottom: 4,
                background: palette.surface0,
                border: `1px solid ${palette.surface1}`,
                borderRadius: 4,
                color: palette.text,
                cursor: "pointer",
                fontSize: 12,
                width: "100%",
                boxSizing: "border-box",
                textAlign: "left",
              }}
            >
              <span style={{ fontSize: 14 }}>{"\u002B"}</span>
              <span>{messages["snippets.new"]}</span>
            </button>
            {snippets.length === 0 ? (
              <EmptyState message={messages["snippets.empty"]} />
            ) : (
              snippets.map((snip, i) => {
                const isSelected = selectedIndex === i;
                const vars = extractVariables(snip.template);
                const firstLine = snip.template.split("\n")[0];
                return (
                  <div
                    key={snip.id}
                    data-idx={i}
                    onMouseEnter={() => onSelect(i)}
                    onClick={() => onSnippetUse(snip)}
                    style={{
                      padding: "6px 8px",
                      borderRadius: 4,
                      background: isSelected ? palette.surface0 : "transparent",
                      borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ color: palette.text, fontWeight: 500, fontSize: 12 }}>
                        {snip.name}
                      </div>
                      {isSelected && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onSnippetDelete(snip.id); }}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: palette.red,
                            cursor: "pointer",
                            fontSize: 14,
                            padding: "2px 4px",
                            lineHeight: 1,
                            flexShrink: 0,
                          }}
                        >
                          {"\u2715"}
                        </button>
                      )}
                    </div>
                    <div style={{
                      fontSize: 11,
                      color: palette.overlay0,
                      fontFamily: "monospace",
                      marginTop: 2,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}>
                      {firstLine}
                    </div>
                    {vars.length > 0 && (
                      <div style={{ fontSize: 10, color: palette.blue, marginTop: 2 }}>
                        {vars.map((v) => `{{${v}}}`).join(" ")}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </>
        ) : (
          // Recent view
          recentItems.length === 0 ? (
            query ? (
              <div style={{ opacity: 0.5, textAlign: "center", marginTop: 20 }}>
                {messages["search.noResults"]}
              </div>
            ) : (
              <EmptyState message={messages["sidebar.empty.commands"]} />
            )
          ) : (
            recentItems.map((entry, i) => {
              const isSelected = selectedIndex === i;
              const isPinned = pinnedSet.has(entry.command);
              return (
                <div
                  key={entry.id}
                  data-idx={i}
                  onMouseEnter={() => onSelect(i)}
                  onClick={() => onPaste(entry.command)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 4,
                    background: isSelected ? palette.surface0 : "transparent",
                    borderLeft: isSelected ? `2px solid ${palette.blue}` : "2px solid transparent",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{
                      color: palette.text,
                      fontSize: 12,
                      fontFamily: "monospace",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      flex: 1,
                      minWidth: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                    }}>
                      {isPinned && <span style={{ color: palette.yellow, fontSize: 11, flexShrink: 0 }}>{"\u2605"}</span>}
                      {entry.command}
                    </div>
                    {isSelected && !isPinned && (
                      <button
                        onClick={(e) => { e.stopPropagation(); onPin(entry.command); }}
                        title="Pin"
                        style={{
                          background: "transparent",
                          border: "none",
                          color: palette.subtext0,
                          cursor: "pointer",
                          fontSize: 12,
                          padding: "2px 4px",
                          lineHeight: 1,
                          flexShrink: 0,
                        }}
                      >
                        {"\u2606"}
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: palette.overlay0, marginTop: 1, display: "flex", gap: 8 }}>
                    <span>{formatTime(entry.executedAt)}</span>
                    {entry.cwd && (
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {entry.cwd.replace(/^\/Users\/[^/]+/, "~")}
                      </span>
                    )}
                    {entry.sshHost && (
                      <span style={{ color: palette.green }}>{entry.sshHost}</span>
                    )}
                  </div>
                </div>
              );
            })
          )
        )}
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        opacity: 0.6,
        textAlign: "center",
      }}
    >
      {message}
    </div>
  );
}

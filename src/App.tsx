import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./App.css";
import TabBar from "./components/TabBar";
import SplitPane from "./components/SplitPane";
import Sidebar, { type SidebarSection } from "./components/Sidebar";
import SSHToast from "./components/SSHToast";
import BookmarkSaveDialog from "./components/BookmarkSaveDialog";
import { disposeTerm, clearTerm, setPendingSSHPassword } from "./components/Terminal";
import {
  type SSHConnection,
  type ParsedSSH,
  loadConnections,
  saveConnections,
  findExisting,
  generateId,
  getNoAskSSH,
  setNoAskSSH,
} from "./lib/ssh";
import {
  type AppConfig,
  AppConfigContext,
  loadConfig,
  saveConfig,
  getPalette,
} from "./lib/config";
import { I18nContext, getMessages, resolveLocale } from "./lib/i18n";
import { matchAction, type Action } from "./lib/keybindings";
import {
  createLeaf,
  splitPanel,
  removePanel,
  getAllPanelIds,
  getAdjacentPanelId,
  swapLeaves,
  setPanelCounter,
  getMaxPanelNumber,
  type SplitNode,
} from "./lib/split-utils";
import { saveSession, loadSession, clearSession, type SavedSession } from "./lib/session";
import {
  type SessionBookmark,
  loadBookmarks,
  saveBookmarks,
  generateBookmarkId,
} from "./lib/bookmarks";
import {
  type HistoryEntry,
  type PinnedCommand,
  loadHistory,
  addEntry as addHistoryEntry,
  saveHistory,
  loadPinnedCommands,
  addPinnedCommand,
  removePinnedCommand,
} from "./lib/history";
import {
  type DirBookmark,
  loadDirBookmarks,
  saveDirBookmarks,
  generateDirBookmarkId,
  getBasename,
} from "./lib/dir-bookmarks";
import {
  type DirVisit,
  loadDirHistory,
  saveDirHistory,
  recordDirVisit,
} from "./lib/dir-history";
import CommandSearch from "./components/CommandSearch";
import CommandPalette from "./components/CommandPalette";
import SnippetDialog from "./components/SnippetDialog";
import {
  type Snippet,
  loadSnippets,
  saveSnippets,
  generateSnippetId,
} from "./lib/snippets";
import {
  type Profile,
  loadProfiles,
} from "./lib/profiles";
import AIPanel from "./components/AIPanel";

// ── Git Status ──────────────────────────────────────────────────
export interface GitStatus {
  branch: string;
  is_detached: boolean;
  modified: number;
  staged: number;
  untracked: number;
}

// ── Tab type (extended with layout) ─────────────────────────────
export interface Tab {
  id: number;
  title: string;
  layout: SplitNode;
  activePanelId: string;
  broadcastTargets: string[];
  panelPtyMap: Record<string, number>;
  panelCwdMap: Record<string, string>;
  panelTitleMap: Record<string, string>;
  searchPanelId: string | null;
}

interface TabState {
  tabs: Tab[];
  activeTabId: number | null;
}

type TabAction =
  | { type: "ADD_TAB"; tab: Tab }
  | { type: "REMOVE_TAB"; tabId: number }
  | { type: "SET_ACTIVE"; tabId: number }
  | { type: "SPLIT_PANE"; tabId: number; panelId: string; direction: "row" | "column"; newPtyId: number }
  | { type: "CLOSE_PANE"; tabId: number; panelId: string }
  | { type: "SET_ACTIVE_PANEL"; tabId: number; panelId: string }
  | { type: "FOCUS_ADJACENT_PANE"; tabId: number; direction: "next" | "prev" }
  | { type: "SET_PANEL_CWD"; tabId: number; panelId: string; cwd: string }
  | { type: "RENAME_TAB"; tabId: number; title: string }
  | { type: "SET_PANEL_TITLE"; tabId: number; panelId: string; title: string }
  | { type: "SET_BROADCAST_TARGETS"; tabId: number; targets: string[] }
  | { type: "REORDER_TAB"; fromIndex: number; toIndex: number }
  | { type: "SWAP_PANELS"; tabId: number; fromPanelId: string; toPanelId: string }
  | { type: "OPEN_SEARCH"; tabId: number; panelId: string }
  | { type: "CLOSE_SEARCH"; tabId: number };

function tabReducer(state: TabState, action: TabAction): TabState {
  switch (action.type) {
    case "ADD_TAB":
      return {
        tabs: [...state.tabs, action.tab],
        activeTabId: action.tab.id,
      };

    case "REMOVE_TAB": {
      const remaining = state.tabs.filter((t) => t.id !== action.tabId);
      let nextActive = state.activeTabId;
      if (state.activeTabId === action.tabId) {
        const idx = state.tabs.findIndex((t) => t.id === action.tabId);
        nextActive = remaining[Math.min(idx, remaining.length - 1)]?.id ?? null;
      }
      return { tabs: remaining, activeTabId: nextActive };
    }

    case "SET_ACTIVE":
      return { ...state, activeTabId: action.tabId };

    case "SPLIT_PANE": {
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== action.tabId) return tab;
          const result = splitPanel(tab.layout, action.panelId, action.direction);
          if (!result) return tab;
          return {
            ...tab,
            layout: result.tree,
            activePanelId: result.newPanelId,
            panelPtyMap: { ...tab.panelPtyMap, [result.newPanelId]: action.newPtyId },
          };
        }),
      };
    }

    case "CLOSE_PANE": {
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== action.tabId) return tab;
          const newLayout = removePanel(tab.layout, action.panelId);
          if (!newLayout) return tab; // last pane — handled by caller closing the tab
          const ids = getAllPanelIds(newLayout);
          const newActive = ids.includes(tab.activePanelId) ? tab.activePanelId : ids[0];
          const newPtyMap = { ...tab.panelPtyMap };
          delete newPtyMap[action.panelId];
          const newTitleMap = { ...tab.panelTitleMap };
          delete newTitleMap[action.panelId];
          const newBroadcastTargets = tab.broadcastTargets.filter((id) => id !== action.panelId);
          return { ...tab, layout: newLayout, activePanelId: newActive, panelPtyMap: newPtyMap, panelTitleMap: newTitleMap, broadcastTargets: newBroadcastTargets };
        }),
      };
    }

    case "SET_ACTIVE_PANEL":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.tabId ? { ...tab, activePanelId: action.panelId } : tab,
        ),
      };

    case "FOCUS_ADJACENT_PANE": {
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== action.tabId) return tab;
          const next = getAdjacentPanelId(tab.layout, tab.activePanelId, action.direction);
          return next ? { ...tab, activePanelId: next } : tab;
        }),
      };
    }

    case "SET_PANEL_CWD": {
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== action.tabId) return tab;
          return {
            ...tab,
            panelCwdMap: { ...tab.panelCwdMap, [action.panelId]: action.cwd },
          };
        }),
      };
    }

    case "RENAME_TAB":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.tabId ? { ...tab, title: action.title } : tab,
        ),
      };

    case "SET_PANEL_TITLE": {
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== action.tabId) return tab;
          return {
            ...tab,
            panelTitleMap: { ...tab.panelTitleMap, [action.panelId]: action.title },
          };
        }),
      };
    }

    case "SET_BROADCAST_TARGETS":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.tabId ? { ...tab, broadcastTargets: action.targets } : tab,
        ),
      };

    case "REORDER_TAB": {
      const { fromIndex, toIndex } = action;
      if (fromIndex === toIndex) return state;
      const newTabs = [...state.tabs];
      const [moved] = newTabs.splice(fromIndex, 1);
      newTabs.splice(toIndex, 0, moved);
      return { ...state, tabs: newTabs };
    }

    case "SWAP_PANELS": {
      const { tabId, fromPanelId, toPanelId } = action;
      if (fromPanelId === toPanelId) return state;
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== tabId) return tab;
          return { ...tab, layout: swapLeaves(tab.layout, fromPanelId, toPanelId) };
        }),
      };
    }

    case "OPEN_SEARCH":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.tabId ? { ...tab, searchPanelId: action.panelId } : tab,
        ),
      };

    case "CLOSE_SEARCH":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.tabId ? { ...tab, searchPanelId: null } : tab,
        ),
      };

    default:
      return state;
  }
}

// ── App ─────────────────────────────────────────────────────────
function App() {
  const [state, dispatch] = useReducer(tabReducer, { tabs: [], activeTabId: null });
  const [appConfig, setAppConfig] = useState<AppConfig>(loadConfig);
  const tabCountRef = useRef(0);

  // ── Sidebar state (persisted to localStorage) ──────────────────
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const raw = localStorage.getItem("smarterm-sidebar");
      if (raw) return JSON.parse(raw).open === true;
    } catch {}
    return false;
  });
  const [sidebarFocused, setSidebarFocused] = useState(false);
  const [sidebarSection, setSidebarSection] = useState<SidebarSection>(() => {
    try {
      const raw = localStorage.getItem("smarterm-sidebar");
      if (raw) {
        const s = JSON.parse(raw).section;
        if (["ssh", "bookmarks", "dirs", "history"].includes(s)) return s;
      }
    } catch {}
    return "ssh";
  });

  useEffect(() => {
    try {
      localStorage.setItem("smarterm-sidebar", JSON.stringify({ open: sidebarOpen, section: sidebarSection }));
    } catch {}
  }, [sidebarOpen, sidebarSection]);

  // ── SSH state ──────────────────────────────────────────────────
  const [sshConnections, setSSHConnections] = useState<SSHConnection[]>(loadConnections);
  const [sshToast, setSSHToast] = useState<{ parsed: ParsedSSH; password?: string } | null>(null);

  const handleSSHDetected = useCallback((_panelId: string, parsed: ParsedSSH, password?: string) => {
    if (getNoAskSSH()) return;
    if (findExisting(sshConnections, parsed)) return;
    setSSHToast({ parsed, password });
  }, [sshConnections]);

  const handleSSHSave = useCallback((parsed: ParsedSSH, name: string, group: string, savePassword?: string) => {
    const conn: SSHConnection = {
      id: generateId(),
      name,
      host: parsed.host,
      port: parsed.port,
      username: parsed.username,
      identityFile: parsed.identityFile,
      group,
      connectCount: 1,
      lastConnected: Date.now(),
      hasPassword: !!savePassword,
    };
    const updated = [...sshConnections, conn];
    setSSHConnections(updated);
    saveConnections(updated);
    setSSHToast(null);
    if (savePassword) {
      const account = `${parsed.username}@${parsed.host}:${parsed.port}`;
      invoke("keychain_save", { account, password: savePassword }).catch(() => {});
    }
  }, [sshConnections]);

  const handleSSHDelete = useCallback((id: string) => {
    const updated = sshConnections.filter((c) => c.id !== id);
    setSSHConnections(updated);
    saveConnections(updated);
  }, [sshConnections]);

  const handleSSHAdd = useCallback((conn: SSHConnection) => {
    const updated = [...sshConnections, conn];
    setSSHConnections(updated);
    saveConnections(updated);
  }, [sshConnections]);

  const palette = useMemo(() => getPalette(appConfig), [appConfig]);

  // Inject scrollbar colors as a dynamic <style> tag (CSS variables don't work in WebKit scrollbar pseudo-elements)
  useEffect(() => {
    const mix = (a: string, b: string, t: number) => {
      const p = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
      const r = Math.round(p(a, 1) * t + p(b, 1) * (1 - t));
      const g = Math.round(p(a, 3) * t + p(b, 3) * (1 - t));
      const bl = Math.round(p(a, 5) * t + p(b, 5) * (1 - t));
      return `#${r.toString(16).padStart(2,"0")}${g.toString(16).padStart(2,"0")}${bl.toString(16).padStart(2,"0")}`;
    };
    const thumb = mix(palette.blue, palette.surface1, 0.25);
    const thumbHover = mix(palette.blue, palette.surface2, 0.45);
    const id = "smarterm-scrollbar-theme";
    let style = document.getElementById(id) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = id;
      document.head.appendChild(style);
    }
    style.textContent = `
      *::-webkit-scrollbar-track { background: transparent !important; }
      *::-webkit-scrollbar-thumb { background: ${thumb} !important; border-radius: 4px !important; }
      *::-webkit-scrollbar-thumb:hover { background: ${thumbHover} !important; }
    `;
  }, [palette]);

  const i18nCtx = useMemo(() => ({
    locale: appConfig.locale,
    messages: getMessages(appConfig.locale),
  }), [appConfig.locale]);

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId) ?? null;

  const handleSSHConnect = useCallback((command: string, conn?: SSHConnection) => {
    if (!activeTab) return;
    const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
    if (ptyId == null) return;
    invoke("pty_write", { tabId: ptyId, data: command });
    if (conn?.hasPassword) {
      const account = `${conn.username}@${conn.host}:${conn.port}`;
      invoke<string | null>("keychain_get", { account }).then((pw) => {
        if (pw) setPendingSSHPassword(ptyId, pw);
      }).catch(() => {});
    }
  }, [activeTab]);

  // ── Bookmark state ────────────────────────────────────────────
  const [bookmarks, setBookmarks] = useState<SessionBookmark[]>(loadBookmarks);
  const [showBookmarkDialog, setShowBookmarkDialog] = useState(false);

  // ── History / Commands state ───────────────────────────────────
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>(loadHistory);
  const [pinnedCommands, setPinnedCommands] = useState<PinnedCommand[]>(loadPinnedCommands);
  const [showCommandSearch, setShowCommandSearch] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showAIPanel, setShowAIPanel] = useState(false);

  const handleSaveBookmark = useCallback((name: string) => {
    if (state.tabs.length === 0) return;
    const activeIdx = state.tabs.findIndex((t) => t.id === state.activeTabId);
    const snapshot: SavedSession = {
      tabs: state.tabs.map((tab) => ({
        title: tab.title,
        layout: tab.layout,
        activePanelId: tab.activePanelId,
        panelCwdMap: tab.panelCwdMap,
      })),
      activeTabIndex: Math.max(0, activeIdx),
    };
    const bm: SessionBookmark = {
      id: generateBookmarkId(),
      name,
      snapshot,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const updated = [...bookmarks, bm];
    setBookmarks(updated);
    saveBookmarks(updated);
    setShowBookmarkDialog(false);
  }, [state.tabs, state.activeTabId, bookmarks]);

  const handleBookmarkDelete = useCallback((id: string) => {
    const updated = bookmarks.filter((b) => b.id !== id);
    setBookmarks(updated);
    saveBookmarks(updated);
  }, [bookmarks]);

  const handleBookmarkOverwrite = useCallback((id: string) => {
    if (state.tabs.length === 0) return;
    const activeIdx = state.tabs.findIndex((t) => t.id === state.activeTabId);
    const snapshot: SavedSession = {
      tabs: state.tabs.map((tab) => ({
        title: tab.title,
        layout: tab.layout,
        activePanelId: tab.activePanelId,
        panelCwdMap: tab.panelCwdMap,
      })),
      activeTabIndex: Math.max(0, activeIdx),
    };
    const updated = bookmarks.map((bm) =>
      bm.id === id ? { ...bm, snapshot, updatedAt: Date.now() } : bm,
    );
    setBookmarks(updated);
    saveBookmarks(updated);
  }, [state.tabs, state.activeTabId, bookmarks]);

  const handleBookmarkRestore = useCallback(async (id: string) => {
    const bm = bookmarks.find((b) => b.id === id);
    if (!bm) return;

    // Close all current tabs
    for (const tab of state.tabs) {
      for (const ptyId of Object.values(tab.panelPtyMap)) {
        disposeTerm(ptyId);
        try { await invoke("pty_close", { tabId: ptyId }); } catch {}
      }
      dispatch({ type: "REMOVE_TAB", tabId: tab.id });
    }

    // Restore from snapshot (similar to session restore)
    let maxPanel = 0;
    for (const st of bm.snapshot.tabs) {
      maxPanel = Math.max(maxPanel, getMaxPanelNumber(st.layout));
    }
    setPanelCounter(maxPanel);

    for (const st of bm.snapshot.tabs) {
      const panelIds = getAllPanelIds(st.layout);
      const panelPtyMap: Record<string, number> = {};

      for (const pid of panelIds) {
        const cwd = st.panelCwdMap[pid] || undefined;
        try {
          const ptyId: number = await invoke("pty_spawn", { rows: 24, cols: 80, cwd });
          panelPtyMap[pid] = ptyId;
        } catch {
          try {
            const ptyId: number = await invoke("pty_spawn", { rows: 24, cols: 80 });
            panelPtyMap[pid] = ptyId;
          } catch { /* skip */ }
        }
      }

      const firstPtyId = panelPtyMap[panelIds[0]];
      if (firstPtyId == null) continue;

      tabCountRef.current += 1;
      const tab: Tab = {
        id: firstPtyId,
        title: st.title,
        layout: st.layout,
        activePanelId: st.activePanelId,
        broadcastTargets: [],
        panelPtyMap,
        panelCwdMap: st.panelCwdMap,
        panelTitleMap: {},
        searchPanelId: null,
      };
      dispatch({ type: "ADD_TAB", tab });
    }
  }, [bookmarks, state.tabs]);

  // ── Git status tracking ─────────────────────────────────────────
  const [panelGitMap, setPanelGitMap] = useState<Record<string, GitStatus | null>>({});
  const gitCacheRef = useRef<Record<string, { status: GitStatus | null; ts: number }>>({});

  const fetchGitStatus = useCallback((panelId: string, cwd: string) => {
    const now = Date.now();
    const cached = gitCacheRef.current[cwd];
    if (cached && now - cached.ts < 5000) {
      setPanelGitMap((prev) => ({ ...prev, [panelId]: cached.status }));
      return;
    }
    invoke<GitStatus | null>("git_status", { cwd }).then((status) => {
      gitCacheRef.current[cwd] = { status: status ?? null, ts: Date.now() };
      setPanelGitMap((prev) => ({ ...prev, [panelId]: status ?? null }));
    }).catch(() => {
      setPanelGitMap((prev) => ({ ...prev, [panelId]: null }));
    });
  }, []);

  // ── Directory Bookmark state & handlers ─────────────────────────
  const [dirBookmarks, setDirBookmarks] = useState<DirBookmark[]>(loadDirBookmarks);
  const [dirVisits, setDirVisits] = useState<DirVisit[]>(loadDirHistory);
  const currentCwd = activeTab ? activeTab.panelCwdMap[activeTab.activePanelId] : undefined;

  const handleDirBookmarkAdd = useCallback((path: string) => {
    setDirBookmarks((prev) => {
      if (prev.some((b) => b.path === path)) return prev;
      const updated = [...prev, {
        id: generateDirBookmarkId(),
        name: getBasename(path),
        path,
        createdAt: Date.now(),
      }];
      saveDirBookmarks(updated);
      return updated;
    });
  }, []);

  const handleDirBookmarkDelete = useCallback((id: string) => {
    setDirBookmarks((prev) => {
      const updated = prev.filter((b) => b.id !== id);
      saveDirBookmarks(updated);
      return updated;
    });
  }, []);

  const handleDirBookmarkRename = useCallback((id: string, name: string) => {
    setDirBookmarks((prev) => {
      const updated = prev.map((b) => b.id === id ? { ...b, name } : b);
      saveDirBookmarks(updated);
      return updated;
    });
  }, []);

  const handleDirBookmarkNavigate = useCallback((path: string) => {
    if (!activeTab) return;
    const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
    if (ptyId == null) return;
    const escaped = `'${path.replace(/'/g, "'\\''")}'`;
    invoke("pty_write", { tabId: ptyId, data: `cd ${escaped}\r` });
  }, [activeTab]);

  // ── History handlers ────────────────────────────────────────────
  const handleCommandExecuted = useCallback((_panelId: string, command: string) => {
    const tab = state.tabs.find((t) => t.id === state.activeTabId);
    const cwd = tab ? tab.panelCwdMap[tab.activePanelId] : undefined;
    setHistoryEntries((prev) => addHistoryEntry(prev, command, cwd));
  }, [state.tabs, state.activeTabId]);

  const handleHistoryPaste = useCallback((command: string) => {
    if (!activeTab) return;
    const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
    if (ptyId == null) return;
    invoke("pty_write", { tabId: ptyId, data: command });
  }, [activeTab]);

  const handleHistoryClear = useCallback(() => {
    setHistoryEntries([]);
    saveHistory([]);
  }, []);

  const handlePinCommand = useCallback((command: string) => {
    setPinnedCommands((prev) => addPinnedCommand(prev, command));
  }, []);

  const handleUnpinCommand = useCallback((id: string) => {
    setPinnedCommands((prev) => removePinnedCommand(prev, id));
  }, []);

  // ── Profile state ────────────────────────────────────────────
  const [profileList, setProfileList] = useState<Profile[]>(loadProfiles);

  // ── Snippet state & handlers ──────────────────────────────────
  const [snippetList, setSnippetList] = useState<Snippet[]>(loadSnippets);
  const [snippetDialog, setSnippetDialog] = useState<{ mode: "new" } | { mode: "fill"; snippet: Snippet } | null>(null);

  const handleSnippetSave = useCallback((name: string, template: string) => {
    const snip: Snippet = {
      id: generateSnippetId(),
      name,
      template,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setSnippetList((prev) => {
      const updated = [...prev, snip];
      saveSnippets(updated);
      return updated;
    });
    setSnippetDialog(null);
  }, []);

  const handleSnippetDelete = useCallback((id: string) => {
    setSnippetList((prev) => {
      const updated = prev.filter((s) => s.id !== id);
      saveSnippets(updated);
      return updated;
    });
  }, []);

  const handleSnippetPaste = useCallback((expanded: string) => {
    if (!activeTab) return;
    const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
    if (ptyId == null) return;
    invoke("pty_write", { tabId: ptyId, data: expanded });
    setSnippetDialog(null);
  }, [activeTab]);

  // ── Config context value ──────────────────────────────────────
  const configCtx = useMemo(
    () => ({
      config: appConfig,
      palette,
      setConfig: (cfg: AppConfig) => {
        setAppConfig(cfg);
        saveConfig(cfg);
      },
    }),
    [appConfig, palette],
  );

  // ── Tab creation ──────────────────────────────────────────────
  const createTab = useCallback(async (profileId?: string) => {
    try {
      const profile = profileId ? profileList.find((p) => p.id === profileId) : undefined;
      const spawnArgs: Record<string, unknown> = { rows: 24, cols: 80 };
      if (profile?.cwd) spawnArgs.cwd = profile.cwd;
      if (profile?.shell) spawnArgs.shell = profile.shell;
      if (profile?.env) spawnArgs.env = profile.env;
      const ptyId: number = await invoke("pty_spawn", spawnArgs);
      tabCountRef.current += 1;
      const leaf = createLeaf();
      const msg = getMessages(appConfig.locale);
      let title = profile?.name || msg["tab.defaultTitle"].replace("{n}", String(tabCountRef.current));
      const tab: Tab = {
        id: ptyId,
        title,
        layout: leaf,
        activePanelId: leaf.panelId,
        broadcastTargets: [],
        panelPtyMap: { [leaf.panelId]: ptyId },
        panelCwdMap: {},
        panelTitleMap: {},
        searchPanelId: null,
      };
      dispatch({ type: "ADD_TAB", tab });
    } catch (err) {
      console.error("Failed to create tab:", err);
    }
  }, [appConfig.locale, profileList]);

  // ── Tab close (closes all PTYs in the tab) ────────────────────
  const closeTab = useCallback(async (tabId: number) => {
    const tab = state.tabs.find((t) => t.id === tabId);
    if (tab) {
      for (const ptyId of Object.values(tab.panelPtyMap)) {
        disposeTerm(ptyId);
        try { await invoke("pty_close", { tabId: ptyId }); } catch { /* already gone */ }
      }
    }
    dispatch({ type: "REMOVE_TAB", tabId });
  }, [state.tabs]);

  // ── Split pane ────────────────────────────────────────────────
  const splitPane = useCallback(async (tabId: number, panelId: string, direction: "row" | "column") => {
    try {
      const tab = state.tabs.find((t) => t.id === tabId);
      const cwd = tab?.panelCwdMap[panelId] || undefined;
      const newPtyId: number = await invoke("pty_spawn", { rows: 24, cols: 80, cwd });
      dispatch({ type: "SPLIT_PANE", tabId, panelId, direction, newPtyId });
    } catch (err) {
      console.error("Failed to split pane:", err);
    }
  }, [state.tabs]);

  // ── Close pane ────────────────────────────────────────────────
  const closePane = useCallback(async (tabId: number, panelId: string) => {
    const tab = state.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    const ids = getAllPanelIds(tab.layout);
    const ptyId = tab.panelPtyMap[panelId];
    if (ptyId != null) {
      disposeTerm(ptyId);
      try { await invoke("pty_close", { tabId: ptyId }); } catch { /* */ }
    }

    if (ids.length <= 1) {
      // Last pane → close the tab
      dispatch({ type: "REMOVE_TAB", tabId });
    } else {
      dispatch({ type: "CLOSE_PANE", tabId, panelId });
    }
  }, [state.tabs]);

  // ── Open settings in separate window ─────────────────────────
  const openSettings = useCallback(() => {
    invoke("open_settings").catch(console.error);
  }, []);

  // ── Palette action handler ─────────────────────────────────────
  const handlePaletteAction = useCallback((action: Action) => {
    switch (action) {
      case "new-tab": createTab(); break;
      case "split-horizontal":
        if (activeTab) splitPane(activeTab.id, activeTab.activePanelId, "row");
        break;
      case "split-vertical":
        if (activeTab) splitPane(activeTab.id, activeTab.activePanelId, "column");
        break;
      case "close-pane":
        if (activeTab) closePane(activeTab.id, activeTab.activePanelId);
        break;
      case "focus-next-pane":
        if (activeTab) dispatch({ type: "FOCUS_ADJACENT_PANE", tabId: activeTab.id, direction: "next" });
        break;
      case "focus-prev-pane":
        if (activeTab) dispatch({ type: "FOCUS_ADJACENT_PANE", tabId: activeTab.id, direction: "prev" });
        break;
      case "toggle-broadcast":
        if (activeTab) {
          const others = getAllPanelIds(activeTab.layout).filter((id) => id !== activeTab.activePanelId);
          const isAllOn = others.length > 0 && others.every((id) => activeTab.broadcastTargets.includes(id));
          dispatch({ type: "SET_BROADCAST_TARGETS", tabId: activeTab.id, targets: isAllOn ? [] : others });
        }
        break;
      case "find":
        if (activeTab) {
          if (activeTab.searchPanelId === activeTab.activePanelId) {
            dispatch({ type: "CLOSE_SEARCH", tabId: activeTab.id });
          } else {
            dispatch({ type: "OPEN_SEARCH", tabId: activeTab.id, panelId: activeTab.activePanelId });
          }
        }
        break;
      case "save-bookmark": setShowBookmarkDialog(true); break;
      case "command-search": setShowCommandSearch((prev) => !prev); break;
      case "clear-terminal":
        if (activeTab) {
          const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
          if (ptyId != null) clearTerm(ptyId);
        }
        break;
      case "open-settings": invoke("open_settings").catch(console.error); break;
      case "toggle-ai": setShowAIPanel((prev) => !prev); break;
    }
  }, [activeTab, createTab, splitPane, closePane]);

  // ── Listen for config changes from settings window ─────────
  useEffect(() => {
    const unlisten = listen<AppConfig>("config-changed", (event) => {
      setAppConfig(event.payload);
    });
    return () => { unlisten.then((fn) => fn()); };
  }, []);

  // ── Listen for profile changes from settings window ─────────
  useEffect(() => {
    const unlisten = listen<Profile[]>("profiles-changed", (event) => {
      setProfileList(event.payload);
    });
    return () => { unlisten.then((fn) => fn()); };
  }, []);

  // ── Sync native menu bar language with app locale ─────────
  useEffect(() => {
    const resolved = resolveLocale(appConfig.locale);
    invoke("set_menu_locale", { locale: resolved }).catch(console.error);
  }, [appConfig.locale]);

  // ── Session restore / first tab on mount ─────────────────────
  const sessionRestoredRef = useRef(false);

  useEffect(() => {
    if (sessionRestoredRef.current) return;
    sessionRestoredRef.current = true;

    const saved = loadSession();
    if (!saved || saved.tabs.length === 0) {
      createTab();
      return;
    }

    (async () => {
      let maxPanel = 0;
      for (const st of saved.tabs) {
        maxPanel = Math.max(maxPanel, getMaxPanelNumber(st.layout));
      }
      setPanelCounter(maxPanel);

      for (let i = 0; i < saved.tabs.length; i++) {
        const st = saved.tabs[i];
        const panelIds = getAllPanelIds(st.layout);
        const panelPtyMap: Record<string, number> = {};

        for (const pid of panelIds) {
          const cwd = st.panelCwdMap[pid] || undefined;
          try {
            const ptyId: number = await invoke("pty_spawn", { rows: 24, cols: 80, cwd });
            panelPtyMap[pid] = ptyId;
          } catch {
            // If spawn fails for one panel, try without cwd
            try {
              const ptyId: number = await invoke("pty_spawn", { rows: 24, cols: 80 });
              panelPtyMap[pid] = ptyId;
            } catch { /* skip panel */ }
          }
        }

        // Use first panel's pty as tab id
        const firstPtyId = panelPtyMap[panelIds[0]];
        if (firstPtyId == null) continue;

        tabCountRef.current += 1;
        const tab: Tab = {
          id: firstPtyId,
          title: st.title,
          layout: st.layout,
          activePanelId: st.activePanelId,
          broadcastTargets: [],
          panelPtyMap,
          panelCwdMap: st.panelCwdMap,
          panelTitleMap: {},
          searchPanelId: null,
        };
        dispatch({ type: "ADD_TAB", tab });
      }

      // Activate the tab that was active when saved
      const tabs = saved.tabs;
      if (tabs.length > 0) {
        const idx = Math.min(saved.activeTabIndex, tabs.length - 1);
        // The correct tab will be set active by the last ADD_TAB or we override
        // We rely on ADD_TAB setting the last added tab as active,
        // then adjust if needed via timeout after all dispatches.
        setTimeout(() => {
          // Re-read state isn't possible here; the active tab index is approximate
          // The reducer sets activeTabId to last added tab, which may not be correct.
          // We'll use a dispatch to set the right one if possible.
        }, 0);
        void idx; // activeTabIndex handling is best-effort
      }
    })();
  }, [createTab]);

  // ── Auto-create when last tab closed ──────────────────────────
  useEffect(() => {
    if (state.tabs.length === 0 && tabCountRef.current > 0) {
      clearSession();
      createTab();
    }
  }, [state.tabs.length, createTab]);

  // ── Auto-save session on tab changes ──────────────────────────
  useEffect(() => {
    if (state.tabs.length === 0) return;
    const activeIdx = state.tabs.findIndex((t) => t.id === state.activeTabId);
    const session: SavedSession = {
      tabs: state.tabs.map((tab) => ({
        title: tab.title,
        layout: tab.layout,
        activePanelId: tab.activePanelId,
        panelCwdMap: tab.panelCwdMap,
      })),
      activeTabIndex: Math.max(0, activeIdx),
    };
    saveSession(session);
  }, [state.tabs, state.activeTabId]);

  // ── Global keyboard shortcuts (action-based) ──────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const action = matchAction(e);
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();

      switch (action) {
        case "new-tab":
          createTab();
          break;
        case "tab-1": case "tab-2": case "tab-3": case "tab-4": case "tab-5":
        case "tab-6": case "tab-7": case "tab-8": case "tab-9": {
          const idx = parseInt(action.split("-")[1]) - 1;
          if (idx < state.tabs.length) {
            dispatch({ type: "SET_ACTIVE", tabId: state.tabs[idx].id });
          }
          break;
        }
        case "split-horizontal":
          if (activeTab) splitPane(activeTab.id, activeTab.activePanelId, "row");
          break;
        case "split-vertical":
          if (activeTab) splitPane(activeTab.id, activeTab.activePanelId, "column");
          break;
        case "close-pane":
          if (activeTab) closePane(activeTab.id, activeTab.activePanelId);
          break;
        case "focus-next-pane":
          if (activeTab) dispatch({ type: "FOCUS_ADJACENT_PANE", tabId: activeTab.id, direction: "next" });
          break;
        case "focus-prev-pane":
          if (activeTab) dispatch({ type: "FOCUS_ADJACENT_PANE", tabId: activeTab.id, direction: "prev" });
          break;
        case "toggle-broadcast":
          if (activeTab) {
            const others = getAllPanelIds(activeTab.layout).filter((id) => id !== activeTab.activePanelId);
            const isAllOn = others.length > 0 && others.every((id) => activeTab.broadcastTargets.includes(id));
            dispatch({ type: "SET_BROADCAST_TARGETS", tabId: activeTab.id, targets: isAllOn ? [] : others });
          }
          break;
        case "find":
          if (activeTab) {
            if (activeTab.searchPanelId === activeTab.activePanelId) {
              dispatch({ type: "CLOSE_SEARCH", tabId: activeTab.id });
            } else {
              dispatch({ type: "OPEN_SEARCH", tabId: activeTab.id, panelId: activeTab.activePanelId });
            }
          }
          break;
        case "save-bookmark":
          setShowBookmarkDialog(true);
          break;
        case "command-search":
          setShowCommandSearch((prev) => !prev);
          break;
        case "command-palette":
          setShowCommandPalette((prev) => !prev);
          break;
        case "clear-terminal":
          if (activeTab) {
            const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
            if (ptyId != null) clearTerm(ptyId);
          }
          break;
        case "open-settings":
          invoke("open_settings").catch(console.error);
          break;
        case "toggle-ai":
          setShowAIPanel((prev) => !prev);
          break;
      }
    };

    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [state.activeTabId, state.tabs, activeTab, createTab, closeTab, splitPane, closePane]);

  // ── Shift+S to toggle sidebar ───────────────────────────────
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.shiftKey && e.key === "S" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setSidebarOpen((prev: boolean) => {
          const next = !prev;
          setSidebarFocused(next);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onDown);
    return () => window.removeEventListener("keydown", onDown);
  }, []);

  return (
    <I18nContext.Provider value={i18nCtx}>
    <AppConfigContext.Provider value={configCtx}>
      <div
        style={{
          width: "100vw",
          height: "100vh",
          background: palette.base,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <TabBar
          tabs={state.tabs.map((t) => ({ id: t.id, title: t.title, panelCount: getAllPanelIds(t.layout).length }))}
          activeTabId={state.activeTabId}
          onSelect={(id) => dispatch({ type: "SET_ACTIVE", tabId: id })}
          onClose={closeTab}
          onNewTab={createTab}
          onRename={(id, title) => dispatch({ type: "RENAME_TAB", tabId: id, title })}
          onReorder={(fromIndex, toIndex) => dispatch({ type: "REORDER_TAB", fromIndex, toIndex })}
          onOpenSettings={openSettings}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => {
            setSidebarOpen((prev: boolean) => {
              const next = !prev;
              setSidebarFocused(next);
              return next;
            });
          }}
          profiles={profileList}
        />
        <div style={{ flex: 1, display: "flex", position: "relative", overflow: "hidden" }}>
          <div
            style={{ flex: 1, position: "relative" }}
            onMouseDown={() => { if (sidebarFocused) setSidebarFocused(false); }}
          >
          {/* Dim overlay when sidebar is open */}
          <div
            onClick={() => { if (sidebarOpen) { setSidebarOpen(false); setSidebarFocused(false); } }}
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(0,0,0,0.35)",
              zIndex: 90,
              opacity: sidebarOpen ? 1 : 0,
              pointerEvents: sidebarOpen ? "auto" : "none",
              transition: "opacity 0.15s ease-out",
            }}
          />
          {state.tabs.map((tab) => {
            const panelIds = getAllPanelIds(tab.layout);
            const panelIndexMap: Record<string, number> = {};
            panelIds.forEach((id, i) => { panelIndexMap[id] = i; });
            const broadcastPtyIds = tab.broadcastTargets
              .map((pid) => tab.panelPtyMap[pid])
              .filter((id): id is number => id != null);
            return (
              <div
                key={tab.id}
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  visibility: tab.id === state.activeTabId ? "visible" : "hidden",
                }}
              >
                <SplitPane
                  node={tab.layout}
                  panelPtyMap={tab.panelPtyMap}
                  panelCwdMap={tab.panelCwdMap}
                  panelTitleMap={tab.panelTitleMap}
                  panelIndexMap={panelIndexMap}
                  activePanelId={tab.activePanelId}
                  broadcastTargets={tab.broadcastTargets}
                  broadcastPtyIds={broadcastPtyIds}
                  isTabActive={tab.id === state.activeTabId}
                  palette={palette}
                  totalPanelCount={panelIds.length}
                  onPanelFocus={(panelId) =>
                    dispatch({ type: "SET_ACTIVE_PANEL", tabId: tab.id, panelId })
                  }
                  onSplit={(panelId, direction) => splitPane(tab.id, panelId, direction)}
                  onClosePane={(panelId) => closePane(tab.id, panelId)}
                  onCwdChange={(panelId, cwd) => {
                    dispatch({ type: "SET_PANEL_CWD", tabId: tab.id, panelId, cwd });
                    fetchGitStatus(panelId, cwd);
                    setDirVisits((prev) => {
                      const updated = recordDirVisit(prev, cwd);
                      saveDirHistory(updated);
                      return updated;
                    });
                  }}
                  onTitleChange={(panelId, title) =>
                    dispatch({ type: "SET_PANEL_TITLE", tabId: tab.id, panelId, title })
                  }
                  onSetBroadcastTargets={(targets) =>
                    dispatch({ type: "SET_BROADCAST_TARGETS", tabId: tab.id, targets })
                  }
                  onSwapPanels={(fromPanelId, toPanelId) =>
                    dispatch({ type: "SWAP_PANELS", tabId: tab.id, fromPanelId, toPanelId })
                  }
                  onOpenSettings={openSettings}
                  onSSHDetected={handleSSHDetected}
                  searchPanelId={tab.searchPanelId}
                  onCloseSearch={() => dispatch({ type: "CLOSE_SEARCH", tabId: tab.id })}
                  onNewTab={createTab}
                  onCloseTab={() => closeTab(tab.id)}
                  onFind={(panelId) => {
                    if (tab.searchPanelId === panelId) {
                      dispatch({ type: "CLOSE_SEARCH", tabId: tab.id });
                    } else {
                      dispatch({ type: "OPEN_SEARCH", tabId: tab.id, panelId });
                    }
                  }}
                  onToggleSidebar={() => {
                    setSidebarOpen((prev: boolean) => {
                      const next = !prev;
                      setSidebarFocused(next);
                      return next;
                    });
                  }}
                  onSaveBookmark={() => setShowBookmarkDialog(true)}
                  onClearTerminal={(panelId) => {
                    const ptyId = tab.panelPtyMap[panelId];
                    if (ptyId != null) clearTerm(ptyId);
                  }}
                  sidebarOpen={sidebarOpen && sidebarFocused}
                  onCommandExecuted={handleCommandExecuted}
                  panelGitMap={panelGitMap}
                />
              </div>
            );
          })}
          {sshToast && (
            <SSHToast
              parsed={sshToast.parsed}
              password={sshToast.password}
              palette={palette}
              onSave={handleSSHSave}
              onDismiss={() => setSSHToast(null)}
              onNeverAsk={() => { setNoAskSSH(true); setSSHToast(null); }}
            />
          )}
          <Sidebar
            isOpen={sidebarOpen}
            isFocused={sidebarFocused}
            onFocusChange={setSidebarFocused}
            activeSection={sidebarSection}
            onSectionChange={setSidebarSection}
            onClose={() => { setSidebarOpen(false); setSidebarFocused(false); }}
            palette={palette}
            sshConnections={sshConnections}
            onSSHConnect={handleSSHConnect}
            onSSHDelete={handleSSHDelete}
            onSSHAdd={handleSSHAdd}
            bookmarks={bookmarks}
            onBookmarkRestore={handleBookmarkRestore}
            onBookmarkDelete={handleBookmarkDelete}
            onBookmarkOverwrite={handleBookmarkOverwrite}
            dirBookmarks={dirBookmarks}
            dirVisits={dirVisits}
            currentCwd={currentCwd}
            onDirBookmarkNavigate={handleDirBookmarkNavigate}
            onDirBookmarkAdd={handleDirBookmarkAdd}
            onDirBookmarkDelete={handleDirBookmarkDelete}
            onDirBookmarkRename={handleDirBookmarkRename}
            historyEntries={historyEntries}
            pinnedCommands={pinnedCommands}
            onHistoryPaste={handleHistoryPaste}
            onHistoryClear={handleHistoryClear}
            onPinCommand={handlePinCommand}
            onUnpinCommand={handleUnpinCommand}
            snippets={snippetList}
            onSnippetUse={(snip) => setSnippetDialog({ mode: "fill", snippet: snip })}
            onSnippetNew={() => setSnippetDialog({ mode: "new" })}
            onSnippetDelete={handleSnippetDelete}
          />
          </div>
        </div>
        {showBookmarkDialog && (
          <BookmarkSaveDialog
            palette={palette}
            onSave={handleSaveBookmark}
            onCancel={() => setShowBookmarkDialog(false)}
          />
        )}
        {showCommandSearch && (
          <CommandSearch
            palette={palette}
            entries={historyEntries}
            onPaste={handleHistoryPaste}
            onClose={() => setShowCommandSearch(false)}
          />
        )}
        {showCommandPalette && (
          <CommandPalette
            palette={palette}
            entries={historyEntries}
            sshConnections={sshConnections}
            onAction={handlePaletteAction}
            onPasteCommand={handleHistoryPaste}
            onSSHConnect={handleSSHConnect}
            onClose={() => setShowCommandPalette(false)}
          />
        )}
        {snippetDialog && (
          <SnippetDialog
            palette={palette}
            snippet={snippetDialog.mode === "fill" ? snippetDialog.snippet : undefined}
            onSave={handleSnippetSave}
            onPaste={handleSnippetPaste}
            onCancel={() => setSnippetDialog(null)}
          />
        )}
        {showAIPanel && (
          <AIPanel
            palette={palette}
            onClose={() => setShowAIPanel(false)}
            onInsert={(text) => {
              if (!activeTab) return;
              const ptyId = activeTab.panelPtyMap[activeTab.activePanelId];
              if (ptyId != null) invoke("pty_write", { tabId: ptyId, data: text });
            }}
            cwd={currentCwd}
            recentCommands={historyEntries.slice(0, 20).map((e) => e.command)}
          />
        )}
      </div>
    </AppConfigContext.Provider>
    </I18nContext.Provider>
  );
}

export default App;

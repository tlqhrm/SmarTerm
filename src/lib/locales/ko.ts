import type { Messages } from "../i18n";

export const ko: Messages = {
  // ── Context Menu ──────────────────────────────────────────────
  "menu.splitRight": "오른쪽 분할",
  "menu.splitDown": "아래로 분할",
  "menu.broadcastAll": "전체 브로드캐스트",
  "menu.closePane": "패널 닫기",
  "menu.newTab": "새 탭",
  "menu.closeTab": "탭 닫기",
  "menu.find": "찾기",
  "menu.toggleSidebar": "사이드바 토글",
  "menu.saveBookmark": "북마크 저장",
  "menu.clearTerminal": "터미널 지우기",
  "menu.settings": "설정",

  // ── Settings ──────────────────────────────────────────────────
  "settings.title": "설정",
  "settings.nav.appearance": "외관",
  "settings.nav.font": "글꼴",
  "settings.nav.general": "일반",
  "settings.theme": "테마",
  "settings.themeMocha": "모카 (다크)",
  "settings.themeMacchiato": "마끼아또",
  "settings.themeFrappe": "프라페",
  "settings.themeLatte": "라떼 (라이트)",
  "settings.themeCustom": "커스텀",
  "settings.fontFamily": "글꼴",
  "settings.recentFonts": "최근 사용",
  "settings.allFonts": "전체 글꼴",
  "settings.fontSearch": "글꼴 검색…",
  "settings.fontsLoading": "글꼴 로딩 중…",
  "settings.fontSize": "글꼴 크기: {size}px",
  "settings.lineHeight": "줄 높이: {value}",
  "settings.preview": "미리보기",
  "settings.reset": "기본값 복원",
  "settings.cancel": "취소",
  "settings.save": "적용",
  "settings.language": "언어",
  "settings.languageSystem": "시스템",
  "settings.terminalColors": "터미널 색상",
  "settings.background": "배경색",
  "settings.foreground": "글자색",
  "settings.cursorColor": "커서 색상",
  "settings.selectionBg": "선택 배경색",
  "settings.useThemeDefaults": "테마 기본값 사용",

  // ── Terminal ──────────────────────────────────────────────────
  "terminal.processExited": "[프로세스 종료]",

  // ── Tab ───────────────────────────────────────────────────────
  "tab.defaultTitle": "탭 {n}",

  // ── Keybinding labels ─────────────────────────────────────────
  "kb.newTab": "새 탭",
  "kb.closeTab": "탭 닫기",
  "kb.tab": "탭 {n}",
  "kb.splitHorizontal": "수평 분할",
  "kb.splitVertical": "수직 분할",
  "kb.closePane": "패널 닫기",
  "kb.focusNextPane": "다음 패널",
  "kb.focusPrevPane": "이전 패널",
  "kb.broadcastInput": "브로드캐스트 입력",
  "kb.openSettings": "설정 열기",
  "kb.find": "찾기",

  // ── Search ──────────────────────────────────────────────────────
  "search.placeholder": "검색\u2026",
  "search.noResults": "결과 없음",

  // ── Sidebar ────────────────────────────────────────────────────
  "sidebar.ssh": "SSH",
  "sidebar.bookmarks": "북마크",
  "sidebar.history": "히스토리",
  "sidebar.empty.ssh": "저장된 SSH 연결 없음",
  "sidebar.empty.bookmarks": "저장된 북마크 없음",
  "sidebar.empty.history": "명령어 히스토리 없음",
  "kb.toggleSidebar": "사이드바 토글",

  // ── SSH ────────────────────────────────────────────────────────
  "ssh.detected": "SSH 감지: {host}",
  "ssh.save": "저장",
  "ssh.dismiss": "닫기",
  "ssh.neverAsk": "다시 묻지 않기",
  "ssh.saveTitle": "SSH 연결 저장",
  "ssh.name": "이름",
  "ssh.group": "그룹",
  "ssh.connect": "연결",
  "ssh.delete": "삭제",
  "ssh.lastConnected": "마지막: {time}",

  // ── Bookmarks ──────────────────────────────────────────────────
  "bookmark.saveTitle": "세션 북마크 저장",
  "bookmark.name": "북마크 이름",
  "bookmark.save": "저장",
  "bookmark.cancel": "취소",
  "bookmark.restore": "복원",
  "bookmark.delete": "삭제",
  "bookmark.overwrite": "덮어쓰기",
  "bookmark.tabs": "탭 {n}개",
  "bookmark.created": "생성: {time}",
  "kb.saveBookmark": "북마크 저장",
  "kb.clearTerminal": "터미널 지우기",
  "kb.commandSearch": "명령어 검색",

  // ── History ──────────────────────────────────────────────────────
  "history.recent": "최근",
  "history.top": "자주 사용",
  "history.clear": "히스토리 삭제",
  "history.lastUsed": "마지막: {time}",
  "history.searchPlaceholder": "명령어 검색\u2026",
} as const;

# SmarTerm PoC 진행상황

## 2026-03-28 — PoC 완료

### PoC 완료 (기본 터미널)
- **Step 1**: Rust v1.94.1, create-tauri-app v4.7.0 설치
- **Step 2**: React+TS 템플릿, Tailwind CSS v4, xterm.js v6 설치
- **Step 3**: Rust 백엔드 — portable-pty, Tauri IPC (spawn/write/resize)
- **Step 4**: React 프론트엔드 — xterm.js + Catppuccin Mocha 테마
- **Step 5**: 검증 완료 — 셸 프롬프트, 명령어 실행, 한글, 리사이즈

### 추가 구현
- `tauri-plugin-window-state` — 창 위치/크기 기억
- Tailwind preflight 비활성화 (xterm 렌더링 호환)
- React StrictMode 제거 (PTY 중복 spawn 방지)

### 디버깅 이력
- xterm v6 `allowProposedApi: true` 필요 (Unicode11 addon)
- Tailwind v4 preflight이 xterm canvas 렌더링 방해 → `layer(utilities)` 로 해결
- DevTools 자동 오픈이 xterm 영역 덮음 → 제거

## 2026-03-28 — 한글 IME 수정
- WKWebView에서 xterm.js textarea가 IME composition 이벤트를 못 받는 문제
- 해결: 별도 hidden `<input>` + composition overlay 방식으로 우회
- `fakeXtermFocus()`: 합성 focus 이벤트로 xterm 내장 커서 유지
- `pendingCursorOffset`: 셸 에코 도착 전 오버레이 위치 보정
- 폰트: SF Mono → Menlo → Monaco fallback (모든 맥 호환)

## 2026-03-28 — Phase 1: 탭 UI 구현
### 변경 사항
- **Rust**: `PtyState` 단일 PTY → `HashMap<u32, PtySession>` 멀티 PTY
  - `spawn_pty()` → tab_id 반환, `pty-output` 이벤트에 `{ tab_id, data }` 페이로드
  - `pty_close` 커맨드 추가, `pty-exit` 이벤트로 셸 종료 알림
- **Frontend**: App.tsx에 `useReducer` 탭 상태 관리
  - `createTab()`: PTY spawn → ADD_TAB, `closeTab()`: PTY close → REMOVE_TAB
  - Cmd+T (새 탭), Cmd+W (탭 닫기), Cmd+1~9 (탭 전환)
  - 마지막 탭 닫으면 자동 생성
- **Terminal.tsx**: `tabId` + `isActive` props, 이벤트 필터링, 포커스 관리
  - `visibility: hidden/visible`로 탭 전환 (xterm 인스턴스 + scrollback 유지)
  - 활성 탭만 focusInterval 실행
- **TabBar.tsx**: Catppuccin Mocha 스타일 탭 바 (36px)
- **유틸리티 추출**: `lib/theme.ts`, `lib/terminal-utils.ts`

### 파일 구조
```
src/
├── App.tsx                    # 탭 상태 오케스트레이션
├── components/
│   ├── Terminal.tsx            # 탭별 xterm 인스턴스
│   └── TabBar.tsx              # 탭 바 UI
├── lib/
│   ├── theme.ts                # Catppuccin Mocha 색상
│   └── terminal-utils.ts       # mapKeyToSequence, wcwidth
```

## 2026-03-28 — Phase 1 잔여: 분할 패널 + 테마 + 키바인딩

### 설정 시스템 (`src/lib/config.ts`)
- `AppConfig` 타입: theme (ThemeName), font (family/size/lineHeight)
- `DEFAULT_CONFIG` 기본값, localStorage 저장/로드
- `AppConfigContext` React Context — App.tsx에서 provide
- `useAppConfig()` 훅으로 전역 접근

### 테마 확장 (`src/lib/theme.ts`)
- Catppuccin 4종: mocha, macchiato, frappe, latte
- `CatppuccinPalette` 인터페이스, `ThemeName` 타입
- `getXtermTheme(palette)` → xterm ITheme 생성

### 키바인딩 시스템 (`src/lib/keybindings.ts`)
- `Action` 타입: new-tab, close-tab, tab-1~9, split-*, close-pane, focus-*-pane, open-settings
- `DEFAULT_KEYBINDINGS`: macOS Cmd 기반 단축키 목록
- `matchAction(event, bindings)`: 이벤트 → 액션 매칭 함수
- App.tsx 글로벌 핸들러를 액션 기반으로 리팩터 (하드코딩 제거)

### 분할 패널 시스템
- **`src/lib/split-utils.ts`** — SplitNode 트리:
  - `LeafNode { panelId, flex }` | `ContainerNode { direction, children, flex }`
  - `createLeaf()`, `splitPanel()`, `removePanel()`, `getAllPanelIds()`, `getAdjacentPanelId()`
- **`src/components/SplitPane.tsx`** — 재귀 렌더러:
  - leaf → Terminal 컴포넌트 (panelPtyMap에서 ptyId 조회)
  - container → flexbox + 자식 재귀
  - 활성 패널 테두리 하이라이트 (palette.blue)
  - 리사이즈 핸들: 드래그로 flex 비율 조절

### 설정 UI (`src/components/SettingsModal.tsx`)
- Cmd+, 로 토글
- 테마 선택: 4종 색상 프리뷰 카드
- 폰트: family 선택, size 슬라이더 (10~24), lineHeight 슬라이더
- 실시간 프리뷰 영역
- localStorage 저장 → 모든 터미널에 즉시 반영

### 통합 변경
- **App.tsx**: Tab 타입에 `layout`, `activePanelId`, `panelPtyMap` 추가
  - reducer 확장: SPLIT_PANE, CLOSE_PANE, SET_ACTIVE_PANEL, FOCUS_ADJACENT_PANE
  - 각 패널이 독립 PTY (`pty_spawn` per split)
  - closeTab → 탭 내 모든 PTY close
- **Terminal.tsx**: `panelId` prop 추가, config context로 테마/폰트 실시간 반영
- **TabBar.tsx**: config context의 palette 사용 (하드코딩 mocha 제거)
- **Rust 백엔드**: 변경 없음 (기존 tab_id 기반 PTY 재활용)

### 키바인딩 목록
| 단축키 | 기능 |
|--------|------|
| Cmd+T | 새 탭 |
| Cmd+W | 탭 닫기 |
| Cmd+1~9 | 탭 전환 |
| Cmd+D | 수평 분할 |
| Cmd+Shift+D | 수직 분할 |
| Cmd+] | 다음 패널 |
| Cmd+[ | 이전 패널 |
| Cmd+Shift+W | 패널 닫기 |
| Cmd+, | 설정 열기 |

### 파일 구조
```
src/
├── App.tsx                    # 탭+분할 상태, Context, 키바인딩
├── App.css
├── components/
│   ├── Terminal.tsx            # 패널별 xterm (config context)
│   ├── TabBar.tsx              # 탭 바 (config context)
│   ├── SplitPane.tsx           # 재귀 분할 렌더러
│   └── SettingsModal.tsx       # 설정 모달
├── lib/
│   ├── config.ts              # AppConfig, Context, localStorage
│   ├── theme.ts               # Catppuccin 4종 + getXtermTheme
│   ├── keybindings.ts         # Action, 매칭 함수
│   ├── split-utils.ts         # SplitNode 트리 유틸
│   └── terminal-utils.ts      # mapKeyToSequence, wcwidth
```

### 빌드 검증
- `npx tsc --noEmit` ✅
- `cargo build` ✅

## 2026-03-29 — 패널 UX 개선

### 패널 이름/인덱스 표시
- OSC 0/2 이스케이프 시퀀스 파싱으로 프로세스 이름 표시 (`vim`, `htop` 등)
- 패널 헤더에 인덱스 번호 (1, 2, 3...) 표시
- `panelTitleMap`, `panelIndexMap` 상태 관리

### 브로드캐스트 입력 (동시 편집)
- iTerm2 스타일 브로드캐스트: 하나의 패널 입력을 다른 패널에 전송
- `broadcastTargets: string[]`로 패널 단위 타겟팅
- `broadcastRef` 패턴: useRef로 main effect 재실행 방지
- `writePty()` 래퍼: 4곳의 `invoke("pty_write")` 호출 통합
- 우클릭 컨텍스트 메뉴에 체크박스 UI (keepOpen: 메뉴 닫힘 방지)
- Cmd+Shift+I 단축키: 전체 토글
- 시각 피드백: 소스+타겟 패널만 peach 색상 표시

### 컨텍스트 메뉴 개선
- `PaneContextMenu`: `checked`, `keepOpen` 속성 지원
- 체크박스 클릭 시 메뉴 유지 (`keepOpen: true`)
- 마우스 오른쪽 클릭 시 패널 포커스 이동 안 함 (`e.button === 0` 체크)

## 2026-03-29 — 다국어 (i18n) 지원

### i18n 시스템 (`src/lib/i18n.ts`)
- `Locale` 타입: `"en" | "ko"`
- `Messages` 타입: 키-값 Record (타입 안전)
- `I18nContext` React Context + `useI18n()` 훅
- `t(key, params?)` 함수: `{param}` 치환 지원
- `getMessages(locale)`: 로케일별 메시지 조회

### 번역 파일
- `src/lib/locales/en.ts` — 영어 (기본)
- `src/lib/locales/ko.ts` — 한국어

### 번역 적용 범위
| 영역 | 키 수 | 적용 파일 |
|------|-------|----------|
| 컨텍스트 메뉴 | 4 | SplitPane.tsx |
| 설정 모달 | 13 | SettingsModal.tsx |
| 터미널 메시지 | 1 | Terminal.tsx |
| 탭 기본 제목 | 1 | App.tsx |
| 키바인딩 라벨 | 10 | keybindings.ts |

### 설정 연동
- `AppConfig`에 `locale: Locale` 필드 추가
- 브라우저 언어 자동 감지 (`navigator.language`)로 기본값 설정
- 설정 모달에 언어 선택 UI 추가 (English / 한국어)
- localStorage에 저장/복원

### 파일 구조
```
src/lib/
├── i18n.ts                # I18n Context, useI18n, t() 함수
├── locales/
│   ├── en.ts              # 영어 번역
│   └── ko.ts              # 한국어 번역
├── config.ts              # AppConfig에 locale 추가
└── keybindings.ts         # label → labelKey (i18n 키 참조)
```

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅

## 2026-03-29 — 커스텀 색상 설정 + 설정 진입점 3개

### 커스텀 터미널 색상
- `TerminalColors` 인터페이스: background, foreground, cursor, selectionBackground
- `AppConfig.terminalColors?` — 테마 기본값 위에 오버라이드
- `getXtermThemeFromConfig()` 에서 커스텀 색상 병합
- 설정 모달에 2x2 그리드 컬러 피커 (배경색, 글자색, 커서, 선택 배경)
- "테마 기본값 사용" 버튼으로 커스텀 색상 초기화
- 미리보기 영역에 커스텀 색상 즉시 반영

### 설정 진입점 3개
1. **우클릭 컨텍스트 메뉴**: `menu.settings` (⌘,) 항목 추가
2. **탭바 톱니바퀴 아이콘**: + 버튼 오른쪽에 SVG 기어 아이콘
3. **시스템 트레이**: Tauri `tray-icon` 기능, Settings… / Quit SmarTerm 메뉴
   - 트레이에서 Settings 클릭 → 메인 윈도우 표시 + 설정 모달 오픈
   - `open-settings` 이벤트로 프론트엔드와 통신

### i18n 키 추가 (7키)
- `menu.settings`, `settings.terminalColors`, `settings.background`
- `settings.foreground`, `settings.cursorColor`, `settings.selectionBg`
- `settings.useThemeDefaults`

### 변경 파일
| 파일 | 변경 |
|------|------|
| `src/lib/locales/en.ts` | 7키 추가 |
| `src/lib/locales/ko.ts` | 7키 추가 |
| `src/lib/config.ts` | TerminalColors, loadConfig/getXtermThemeFromConfig 확장 |
| `src/components/SettingsModal.tsx` | ColorInput 컴포넌트, 컬러 피커 UI |
| `src/components/SplitPane.tsx` | onOpenSettings prop, 컨텍스트 메뉴에 Settings |
| `src/components/TabBar.tsx` | onOpenSettings prop, 기어 아이콘 버튼 |
| `src/App.tsx` | openSettings 콜백, listen("open-settings"), props 전달 |
| `src-tauri/Cargo.toml` | `tray-icon` feature 추가 |
| `src-tauri/src/lib.rs` | TrayIconBuilder setup, 메뉴 이벤트 핸들러 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅
- `cargo build` ✅

## 2026-03-29 — 설정을 별도 OS 윈도우로 분리

### 변경 내용
- 설정을 오버레이 모달 → 네이티브 OS 윈도우 (X 버튼 있는 독립 창)로 변경
- Rust `open_settings` 커맨드: `WebviewWindowBuilder`로 520x640 설정 창 생성/포커스
- `do_open_settings()` 헬퍼: 시스템 트레이에서 직접 호출 (이벤트 대신)
- `SettingsWindow.tsx`: 독립 페이지, 자체 Context provider (I18n, AppConfig)
- `main.tsx`: `?settings` URL 파라미터로 조건부 라우팅
- `SettingsModal.tsx`: 오버레이 래퍼 제거, 콘텐츠만 렌더 (fragment)
- 설정 저장 시 `config-changed` Tauri 이벤트 emit → 메인 윈도우에서 listen하여 즉시 반영
- `capabilities/default.json`: `"settings"` 윈도우 추가

### 변경 파일
| 파일 | 변경 |
|------|------|
| `src-tauri/src/lib.rs` | `open_settings` 커맨드 + `do_open_settings` 헬퍼, 트레이 직접 호출 |
| `src-tauri/capabilities/default.json` | windows에 "settings" 추가 |
| `src/SettingsWindow.tsx` | 신규 — 독립 설정 페이지 |
| `src/main.tsx` | `?settings` 조건부 라우팅 |
| `src/components/SettingsModal.tsx` | 오버레이 제거, 콘텐츠 전용 |
| `src/App.tsx` | `invoke("open_settings")`, `listen("config-changed")`, 모달 코드 제거 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅
- `cargo build` ✅

## 2026-03-29 — 글꼴 UI 개선

### 글꼴 탭 로딩 속도 개선
- Rust: `OnceLock`으로 폰트 리스트 캐싱 (앱 라이프사이클당 1회 열거)
- React: `list_monospace_fonts` 호출을 FontSection → SettingsModal 부모로 이동 (탭 전환마다 재로드 방지)

### 글꼴 선택 UI
- `<select>` 대신 커스텀 드롭다운 컴포넌트
- 클릭하면 드롭다운 패널 열림 (검색 + 폰트 목록)
- 각 폰트를 자체 서체로 미리보기 표시 ("abc 123")
- 검색 필터, 최근 사용 / 전체 글꼴 섹션 분리
- 선택한 폰트: 파란색 왼쪽 테두리 하이라이트
- 폰트 크기/줄 높이 슬라이더에 +/- 스텝 버튼

### i18n 키 추가 (2키)
- `settings.fontSearch`, `settings.fontsLoading`

## 2026-03-29 — Phase 2: 터미널 검색 + 세션 저장/복원

### 터미널 검색 (Cmd+F)
- `@xterm/addon-search` 설치 및 통합
- `SearchBar` 컴포넌트: 터미널 상단 우측 오버레이
  - 실시간 incremental 검색 하이라이트
  - Enter → 다음, Shift+Enter → 이전 결과
  - Esc → 검색 닫기 + 하이라이트 제거
  - 결과 없음 표시
- `keybindings.ts`에 `"find"` 액션 추가 (Cmd+F)
- App.tsx reducer: `OPEN_SEARCH` / `CLOSE_SEARCH` 액션
- Tab에 `searchPanelId: string | null` 필드 추가

### 세션 저장/복원
- `src/lib/session.ts`: `SavedSession` 타입, `saveSession` / `loadSession` / `clearSession`
- 저장 데이터: 탭 제목, 레이아웃 트리, 활성 패널, 각 패널 CWD
- 탭 변경마다 자동 저장 (localStorage)
- 앱 시작 시 복원: 저장된 세션 → 각 패널 PTY 재생성 (CWD 포함)
- 모든 탭 닫힐 시 세션 클리어 (다음 실행 시 새 탭)

### PTY spawn에 CWD 파라미터 추가
- `pty.rs`: `spawn_pty`에 `cwd: Option<String>` 파라미터
- 유효한 디렉토리면 해당 경로로 시작, 없으면 HOME 폴백
- `lib.rs`: `pty_spawn` 커맨드에 cwd 전달

### 패널 분할 시 CWD 상속
- `splitPane()`에서 소스 패널의 CWD를 새 패널에 전달
- 새 패널이 부모 패널과 같은 디렉토리에서 시작

### split-utils 확장
- `setPanelCounter()`: 세션 복원 시 ID 충돌 방지
- `getMaxPanelNumber()`: 트리에서 최대 패널 번호 추출

### i18n 키 추가 (3키)
- `search.placeholder`, `search.noResults`, `kb.find`

### 변경 파일
| 파일 | 변경 |
|------|------|
| `src-tauri/src/pty.rs` | cwd: Option<String> 파라미터 |
| `src-tauri/src/lib.rs` | pty_spawn에 cwd 전달 |
| `package.json` | @xterm/addon-search 추가 |
| `src/lib/keybindings.ts` | "find" 액션 추가 |
| `src/lib/locales/en.ts` | 검색 3키 추가 |
| `src/lib/locales/ko.ts` | 검색 3키 추가 |
| `src/lib/session.ts` | 신규 — 세션 저장/로드/클리어 |
| `src/lib/split-utils.ts` | setPanelCounter, getMaxPanelNumber |
| `src/components/SearchBar.tsx` | 신규 — 검색 바 UI |
| `src/components/Terminal.tsx` | SearchAddon, showSearch/onCloseSearch |
| `src/components/SplitPane.tsx` | searchPanelId, onCloseSearch 전달 |
| `src/App.tsx` | 검색 reducer, 세션 복원/저장, splitPane CWD |

### 키바인딩 추가
| 단축키 | 기능 |
|--------|------|
| Cmd+F | 터미널 검색 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅
- `cargo check` ✅

## 2026-03-29 — 글꼴 감지 강화 + 앱 메뉴바

### 모노스페이스 글꼴 감지 3-pass 하이브리드
- **Pass 1**: `create_for_all_families()` 컬렉션 디스크립터 trait → Osaka-Mono 같은 특수 페이스 감지
- **Pass 2**: `copy_available_font_family_names()` + `new_from_name()` + monospace trait + glyph advance 비교 → Ayuthaya, SimSong 등 추가 감지
- **Pass 3**: 숨겨진 폰트 프로빙 (Courier 등 macOS가 열거에서 숨기는 폰트)
- `is_fixed_pitch()`: 'i', 'M', '0' 세 글자의 glyph advance 비교로 고정폭 판별
- 결과: 12개 → 16개 폰트 감지
- `core-graphics = "0.23"` 의존성 추가

### macOS 앱 메뉴바
- 표준 macOS 앱 메뉴 (SmarTerm 드롭다운): About, Settings (Cmd+,), Hide, Hide Others, Show All, Quit
- `PredefinedMenuItem` 사용으로 네이티브 동작 유지
- `do_open_settings()` 헬퍼로 메뉴/트레이 양쪽에서 설정 창 열기

### 앱 메뉴바 다국어 처리
- `build_app_menu(handle, locale)`: locale에 따라 전체 메뉴 빌드
- `set_menu_locale` Tauri 커맨드: `app.set_menu()`로 메뉴 재빌드 + `MenuItem::set_text()`로 트레이 메뉴 갱신
- `detect_system_locale()`: LANG/LC_ALL 환경변수로 시스템 언어 감지 (초기값)
- `TrayMenuItems` 상태: 트레이 Settings/Quit 아이템 참조 저장
- App.tsx `useEffect`: locale 변경 시 `invoke("set_menu_locale")` 호출로 네이티브 메뉴 동기화

| English | 한국어 |
|---------|--------|
| About SmarTerm | SmarTerm에 관하여 |
| Settings… | 설정… |
| Hide SmarTerm | SmarTerm 숨기기 |
| Hide Others | 기타 숨기기 |
| Show All | 모두 보기 |
| Quit SmarTerm | SmarTerm 종료 |

### 빌드 검증
- `cargo check` ✅
- `npx tsc --noEmit` ✅

## 2026-03-29 — Phase 3: P0 킬러 피처

### Part A: 사이드바 인프라 ✅
- **`src/components/Sidebar.tsx`** (신규): 접이식 좌측 패널 (280px)
  - 3개 섹션 탭: SSH, Bookmarks, History (아이콘 + 라벨)
  - 빈 상태 플레이스홀더 (Part B/C/D에서 채울 예정)
  - Catppuccin palette 스타일링, thin scrollbar
- **`src/App.tsx`**: 레이아웃 변경
  - 기존: `TabBar → SplitPane`
  - 변경: `TabBar → [Sidebar | SplitPane]` (가로 flex)
  - `sidebarOpen`, `sidebarSection` useState + localStorage 영속화
  - `toggle-sidebar` 키보드 핸들러 추가
- **`src/lib/keybindings.ts`**: `"toggle-sidebar"` 액션 + Cmd+B 바인딩
- **i18n**: 7키 추가 (sidebar.ssh, sidebar.bookmarks, sidebar.history, sidebar.empty.*, kb.toggleSidebar)

| 단축키 | 기능 |
|--------|------|
| Cmd+B | 사이드바 토글 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅
- `cargo check` ✅

### Part B: SSH 자동 감지 & 저장 ✅
- **`src/lib/ssh.ts`** (신규): SSH 데이터 모델
  - `SSHConnection` 인터페이스 (id, name, host, port, username, identityFile, group, connectCount, lastConnected)
  - `parseSSHCommand()`: 입력 문자열에서 ssh 명령어 파싱
  - `buildSSHCommand()`: SSHConnection → ssh 명령 문자열
  - `isSSHError()`: PTY 출력에서 SSH 오류 패턴 감지
  - localStorage CRUD (loadConnections, saveConnections)
- **`src/components/SSHToast.tsx`** (신규): SSH 감지 토스트
  - 터미널 상단 슬라이드인 토스트: "SSH 감지: user@host"
  - [저장] → 이름/그룹 입력 다이얼로그, [닫기], [다시 묻지 않기]
  - 5초 후 자동 소멸
- **Terminal.tsx**: SSH 감지 로직
  - 입력 버퍼 추적 → Enter 시 `parseSSHCommand()` 호출
  - 3초 대기 후 에러 없으면 `onSSHDetected` 콜백
  - Ctrl+C, 에러 감지 시 타이머 취소
- **Sidebar SSH 패널**: 그룹별 트리뷰, 클릭 시 접속 (pty_write), 삭제

### Part C: 세션 북마크 ✅
- **`src/lib/bookmarks.ts`** (신규): 북마크 데이터 모델
  - `SessionBookmark` 인터페이스, localStorage CRUD
- **`src/components/BookmarkSaveDialog.tsx`** (신규): 저장 다이얼로그
  - Cmd+Shift+S → 이름 입력 모달
  - 현재 탭 레이아웃 + CWD 스냅샷
- **Sidebar Bookmarks 패널**: 목록, 클릭 → 복원, 덮어쓰기/삭제
- **App.tsx**: 저장, 복원 (기존 탭 닫고 북마크에서 PTY 재생성), 덮어쓰기, 삭제

### Part B+C UX 개선 ✅
- 사이드바를 오른쪽으로 이동 (position: absolute, overlay)
- 탭바에 사이드바 토글 버튼 (톱니바퀴 옆 패널 아이콘)
- 우클릭 컨텍스트 메뉴 확장 (11항목: 새탭, 탭닫기, 분할, 브로드캐스트, 찾기, 터미널지우기, 북마크저장, 사이드바, 설정)
- Cmd+B → Shift 2초 롱프레스로 토글 방식 변경
- 글래스모피즘: `color-mix()` + `backdrop-filter: blur(12px)`
- Tab키로 SSH/북마크/히스토리 섹션 순환 (Shift+Tab 역방향)
- Escape/외부 클릭으로 닫기

### Part D: 명령어 히스토리 & 포커스 수정 ✅
- **터미널 포커스 수정**: 사이드바 열릴 때 터미널 포커스 비활성화
  - `disableFocus` prop → Terminal의 200ms 포커스 인터벌 중단
  - `sidebarOpen` → SplitPane → Terminal로 전달
- **`src/lib/history.ts`** (신규): 히스토리 데이터 모델
  - `HistoryEntry` (id, command, cwd, sshHost, executedAt)
  - `addEntry()`, `searchHistory()`, `getTopCommands()`, `pruneHistory()`
  - localStorage (최대 10,000건)
- **Terminal.tsx**: Enter 키 감지 시 `onCommandExecuted` 콜백 → 히스토리 기록
- **Sidebar History 패널**:
  - 검색 필터, 최근/자주사용 토글 뷰
  - 클릭 → 활성 터미널에 명령어 붙여넣기
  - 히스토리 삭제 버튼
- **`src/components/CommandSearch.tsx`** (신규): 명령어 검색 팝업
  - Cmd+Y → 모달 오버레이, 실시간 검색
  - ↑↓ 네비게이션, Enter → 터미널에 붙여넣기
  - Esc → 닫기
- **i18n**: 6키 추가 (history.recent, history.top, history.clear, history.lastUsed, history.searchPlaceholder, kb.commandSearch)

| 단축키 | 기능 |
|--------|------|
| Shift 2초 홀드 | 사이드바 토글 |
| Cmd+Shift+S | 세션 북마크 저장 |
| Cmd+Y | 명령어 검색 |
| Cmd+K | 터미널 지우기 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅

## 2026-03-29 — Warp 스타일 하단 고정 프롬프트

### 개요
- 기존 iTerm 방식(상단부터 커서 내려감) → **Warp 방식(프롬프트가 화면 하단에 고정)**
- 별도 InputBar 컴포넌트 없이, **xterm 자체가 입력 영역** — 셸 기능 100% 네이티브

### 핵심 구현: 패딩 + Clear 재패딩
- **초기 패딩**: `term.open()` → `fitAddon.fit()` → `\n` × (rows-1) → 커서가 마지막 행으로
  - PTY 출력보다 먼저 적용 (동기 vs 비동기) → 셸 프롬프트가 하단에 표시
- **Clear 감지**: pty-output에서 `\x1b[2J` 감지 시 데이터 분할
  - clear 부분 → xterm 렌더 → 패딩 재삽입 → 나머지(프롬프트) 출력
  - `clear`, Ctrl+L, `reset` 후에도 프롬프트가 하단에 유지
- **Cmd+K**: `term.clear()` (스크롤백 삭제) + `\x0c` (Ctrl+L → 셸 재출력 → 재패딩)

### InputBar 완전 제거
- `src/components/InputBar.tsx` 삭제
- Terminal.tsx에서 제거: InputBar import, StyledCell 타입, inputCells/inputCursorPos state
- PoolEntry에서 제거: inputDisplayRef, cursorPosRef
- syncInputBar() 함수 전체 제거
- JSX: InputBar 오버레이 블록 제거 → xterm만 absolute inset:0

### xterm 커서 항상 표시
- 기존: alt-screen일 때만 커서 (InputBar에 자체 커서 있었으므로)
- 변경: 활성 패널이면 항상 `fakeXtermFocus()` → 네이티브 xterm 커서 표시

### App.css 정리
- InputBar 전용 애니메이션 제거: `@keyframes blink`, `@keyframes pulse`, `.inputbar-cursor`, `.inputbar-running`

### 데이터 흐름
```
시작: term.open() → fit() → \n×(rows-1) → PTY 프롬프트 → 하단 표시

입력: 키 입력 → imeInput → writePty() → sendToPty() → 셸 → xterm 직접 렌더

실행: Enter → PTY → 출력 위로 스크롤 → 새 프롬프트 자연스럽게 하단

Clear: clear/Ctrl+L → PTY → \x1b[2J 감지 → 패딩 삽입 → 프롬프트 하단

Cmd+K: term.clear() + Ctrl+L → 셸 재출력 → \x1b[2J → 패딩 → 하단
```

### 변경 파일
| 파일 | 변경 |
|------|------|
| `src/components/Terminal.tsx` | 패딩 추가, clear 재패딩, InputBar 코드 제거, 커서 항상 표시 |
| `src/components/InputBar.tsx` | 삭제 |
| `src/App.css` | InputBar 애니메이션 제거 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅

## 2026-03-29 — PTY 인터셉션 방식 + 입력 패널 분리

### 개요
- xterm overlay/clip-path 접근 폐기 → **PTY 출력 인터셉션** 방식 도입
- 숨겨진 `promptTerm` (offscreen xterm)에서 프롬프트 모드 PTY 출력 처리
- 메인 xterm은 명령어 출력만 수신, 입력 패널은 promptTerm 버퍼에서 렌더링

### 핵심 구현
- **promptTerm**: offscreen multi-row xterm (메인과 동일 cols/rows)
- **PTY 라우팅**: `isAtPrompt` 플래그로 prompt/running 모드 전환
  - 프롬프트 모드 → promptTerm으로 라우팅, renderInput() 호출
  - 실행 모드 → 메인 xterm으로 라우팅
- **OSC 7 경계**: 명령어 완료 시 OSC 7 → running→prompt 전환, promptTerm.reset()
- **Enter 처리**: promptRawData를 메인 xterm에 리플레이 (히스토리용) → running 모드
- **입력 패널**: chat-like 스타일 (surface0 배경, borderRadius, shadow, maxHeight 40vh)

### Tab Completion 지원
- promptTerm multi-row → 셸 completion 리스트 표시
- `renderInput()`: promptTerm 버퍼 전체 스캔, completion 행 분리
- `cell.isInverse()` 감지: 셸의 선택 항목 하이라이팅 (reverse video)
- OSC 7 + isAtPrompt: 탭 완성 중 OSC 7 재수신 시 promptTerm 리셋 방지

### Edge Case 수정
- **baseY 오프셋 버그**: 긴 completion 리스트 → promptTerm 스크롤백 발생 시
  `buf.baseY` 기반 절대 인덱스로 viewport 행 스캔 (기존: 0부터 스캔 → 잘못된 행 읽음)
- **Multi-line 프롬프트 오분류**: cursorRow 위 행(=프롬프트)을 completion으로 표시하던 버그
  → cursorRow 아래 행만 completion으로 분류
- **readInputFromBuffer**: `buf.cursorY` (viewport 상대) → `buf.baseY + buf.cursorY` (절대 인덱스) 수정
- **Ctrl+C during prompt**: promptRawData 리플레이 + 모드 전환
- **Clear screen (Ctrl+L) during prompt**: promptTerm 리셋 + 메인 xterm 재패딩

### 변경 파일
| 파일 | 변경 |
|------|------|
| `src/components/Terminal.tsx` | PTY 인터셉션, promptTerm, renderInput, edge case 수정 |
| `src/App.css` | input-cursor 블링크, xterm-helper-textarea IME 위치 |

### 빌드 검증
- `npx tsc --noEmit` ✅
- `npx vite build` ✅

### Completion Dropdown 개선
- **Single-column 드롭다운**: 셸 multi-column 출력 → 1열 리스트로 변환
  - `contentMap[]` 기반 gap 감지 (2+ spaces = 항목 경계)
  - Wide char, reverse video 처리
  - Column-major 정렬 (startX → rowY) — 셸 원본 순서 유지
- **Floating dropdown UI**: 채팅 패널 위에 별도 floating overlay
  - `completionElRef` + `completionDropdownRef` 패턴 (pool-safe)
  - `position: absolute; bottom: 100%` — 입력 패널 크기 변경 없이 위로 표시
  - max-height 200px, overflow-y auto, thin scrollbar
  - 입력 패널 maxHeight 40vh → 20vh (completion이 분리되었으므로)
- **Mouse interaction**: 클릭으로 completion 항목 선택
  - `data-text` attribute에 plain text 저장
  - mousedown handler: partial word 계산 → backspace + full text 전송
  - `e.preventDefault()` — imeInput 포커스 유지
  - `.completion-item:hover` CSS 하이라이트
- **상태 연동**: alt-screen, 스크롤 업, running 모드 시 dropdown 자동 숨김

### Auto-Tab Completion (셸 자동 탭 완성)
- **자동 반복 Tab**: 셸이 두 번 Tab 필요할 때 자동으로 두 번째 Tab 전송
  - 100ms 타이머 — 첫 Tab 후 completion 없으면 자동 재전송
  - 로딩 shimmer (`···` 펄스 애니메이션) 즉시 표시로 딜레이 체감 최소화
- **BEL 감지 (`\x07`)**: 셸 beep 신호 인터셉트
  - "Display all N possibilities?" 감지 → 자동 "y" 전송
  - 모호한 BEL → 자동 Tab 재전송
  - `autoTabRetries` 카운터로 무한 BEL→Tab 루프 방지 (max 3, "y" 후 99)
- **UI 억제 (awaitingCompletionResponse)**:
  - 자동 Tab/y 응답 대기 중 렌더링 억제 → "Display all" 텍스트 노출 방지
  - `isDisplayAllLine()` 필터: "Display all N possibilities?" 행을 completion 항목에서 제외
  - 커서가 "Display all" 행 위일 때 렌더링 억제
- **"Display all" 후 2번째 항목 선택 버그 수정**:
  - "y" 전송 후 `autoTabRetries = 99` → 추가 Tab 전송 방지
- **스크롤 아웃 프롬프트 감지 (Case 2)**:
  - 긴 completion 목록 → 원래 프롬프트가 viewport 밖으로 스크롤
  - `cursorRowAbs - firstRow > 2` 조건으로 completion 데이터 영역 감지
  - `aboveScanStart = firstRow`로 첫 행부터 completion 스캔

### 상태 변수 (Auto-Tab)
| 변수 | 역할 |
|------|------|
| `pendingTabTimer` | 100ms 자동 반복 Tab 타이머 |
| `hadCompletionsSinceTab` | Tab 후 completion 도착 여부 |
| `awaitingCompletionResponse` | 자동 Tab/y 응답 대기 중 (렌더링 억제) |
| `autoTabRetries` | BEL→Tab 루프 방지 카운터 |

### 다음
- [ ] AI 통합 (마지막)

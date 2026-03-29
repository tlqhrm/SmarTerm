# SmarTerm PoC — Tauri + React + xterm.js 기본 터미널

## Context
SmarTerm은 "기억하는 터미널" macOS 앱. 스택을 Swift에서 Tauri로 전환했고, 먼저 PoC로 기본 터미널이 동작하는지 검증한다.
목표: Tauri + React + TypeScript + Tailwind + xterm.js + portable-pty로 셸이 뜨고 한글 입력되는 터미널 PoC.

## 기술 스택
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 + xterm.js v6
- **Backend**: Rust + Tauri v2 + portable-pty
- **빌드**: Vite 7

## 단계별 실행 계획

### Step 1: 사전 준비
- [x] Rust 설치 (`rustup`) — v1.94.1
- [x] Tauri CLI 설치 — create-tauri-app v4.7.0

### Step 2: 프로젝트 셋업
- [x] `npm create tauri-app@latest` — React + TS 템플릿
- [x] Tailwind CSS v4 설치 및 설정
- [x] xterm.js v6 및 addon 설치 (fit, web-links, unicode11)

### Step 3: Rust 백엔드 (src-tauri/)
- [x] `portable-pty` 크레이트 추가
- [x] `pty.rs` — PTY 세션 생성/관리
- [x] Tauri IPC 이벤트로 PTY ↔ 프론트 데이터 스트리밍

### Step 4: React 프론트엔드 (src/)
- [x] `Terminal.tsx` — xterm.js 컴포넌트 (Catppuccin Mocha 테마)
- [x] Tauri IPC 연결 (입력 → Rust, 출력 → xterm.js)
- [x] Tailwind로 풀스크린 레이아웃

### Step 5: 검증
- [ ] 셸 프롬프트 뜨는지
- [ ] 명령어 실행 (ls, pwd, echo)
- [ ] 한글 입력/출력
- [ ] 256color (htop, vim)
- [ ] Ctrl+C, Ctrl+D 시그널

### Step 6: Phase 1 — 탭/패널/설정/키바인딩
- [x] 멀티 탭 UI + useReducer 상태 관리
- [x] 분할 패널 시스템 (SplitNode 트리)
- [x] Catppuccin 4종 테마 + 설정 모달
- [x] 액션 기반 키바인딩 시스템

### Step 7: 패널 UX 개선
- [x] OSC 0/2 프로세스 이름 표시
- [x] 패널 인덱스 번호 표시
- [x] 브로드캐스트 입력 (패널 단위 타겟팅)
- [x] 컨텍스트 메뉴 체크박스 UI

### Step 8: 다국어 (i18n)
- [x] i18n 시스템 (Context + useI18n 훅)
- [x] 영어/한국어 번역 (29키)
- [x] 브라우저 언어 자동 감지
- [x] 설정에서 언어 변경 UI

### Step 9: 커스텀 색상 설정 + 설정 진입점
- [x] TerminalColors (bg/fg/cursor/selection) 커스텀 오버라이드
- [x] 설정 모달 컬러 피커 UI
- [x] 우클릭 컨텍스트 메뉴 → 설정
- [x] 탭바 기어 아이콘 → 설정
- [x] 시스템 트레이 메뉴 → 설정 (Tauri tray-icon)

## 주요 파일 구조
```
SmarTerm/
├── docs/
│   ├── PLAN.md              # 전체 계획
│   └── PROGRESS.md          # 진행상황 추적
├── src/                     # React 프론트엔드
│   ├── App.tsx              # 탭+분할 상태, Context, 키바인딩
│   ├── App.css
│   ├── components/
│   │   ├── Terminal.tsx      # 패널별 xterm 인스턴스
│   │   ├── TabBar.tsx        # 탭 바 UI
│   │   ├── SplitPane.tsx     # 재귀 분할 렌더러
│   │   ├── PaneContextMenu.tsx # 컨텍스트 메뉴
│   │   └── SettingsModal.tsx # 설정 모달
│   ├── lib/
│   │   ├── config.ts        # AppConfig, Context, localStorage
│   │   ├── i18n.ts          # I18n Context, useI18n, t()
│   │   ├── locales/
│   │   │   ├── en.ts        # 영어 번역
│   │   │   └── ko.ts        # 한국어 번역
│   │   ├── theme.ts         # Catppuccin 4종 + getXtermTheme
│   │   ├── keybindings.ts   # Action, 매칭 함수
│   │   ├── split-utils.ts   # SplitNode 트리 유틸
│   │   └── terminal-utils.ts # mapKeyToSequence, wcwidth
│   └── main.tsx
├── src-tauri/               # Rust 백엔드
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs
│   │   └── pty.rs
│   ├── capabilities/
│   │   └── default.json
│   └── Cargo.toml
├── vite.config.ts
├── package.json
└── spec.md
```

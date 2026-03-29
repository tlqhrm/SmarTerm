# SmarTerm — MVP 기획서

> "기억하는 터미널" — SSH, 세션, 명령어를 알아서 기억하고 복원하는 macOS 터미널 앱

---

## 1. 프로젝트 개요

| 항목 | 내용 |
|------|------|
| 프로젝트명 | **SmarTerm** |
| 형태 | macOS 독립 터미널 앱 |
| 타겟 유저 | 서버 여러 대 관리하는 백엔드/DevOps 개발자 |
| 핵심 가치 | "내가 뭘 했는지 기억하는 터미널" |
| 경쟁 포지션 | iTerm2의 안정성 + Warp의 UX 혁신 + 아무도 안 한 자동 기억 |

---

## 2. 킬러 피처 (MVP Scope)

### P0 — 없으면 앱이 아닌 것들

#### 2-1. 터미널 기본 기능
- PTY 기반 터미널 에뮬레이터 (xterm-256color 호환)
- 탭, 분할(split pane) 지원
- 테마/폰트 커스터마이징
- zsh, bash, fish 셸 지원
- 한글/유니코드 완벽 지원

#### 2-2. SSH 자동 감지 & 저장
- 유저가 `ssh user@host` 입력 → 접속 성공 감지
- **"이 연결을 저장하시겠습니까?"** 인앱 토스트 알림
- 저장 시 입력 항목: 이름(별칭), 그룹(폴더), 메모
- 저장된 연결 목록 사이드바에 표시
- 클릭 한 번으로 재접속
- `~/.ssh/config` 자동 읽기 (기존 설정 임포트)
- SSH 키 관리 (어떤 키로 접속했는지 기억)

#### 2-3. 세션 북마크 (저장 & 복원)
- 현재 열린 탭들의 상태를 **이름 붙여서 스냅샷 저장**
  - 각 탭의 워킹 디렉토리 (cwd)
  - 탭 제목, 색상
  - 분할 레이아웃
  - SSH 접속 상태 (어디에 연결되어 있었는지)
- 저장된 세션 목록에서 **원클릭 복원**
- 자동 저장 옵션 (앱 종료 시 마지막 상태 자동 저장)
- 예시: "UCWorks 개발" 세션 = API서버 탭 + DB접속 탭 + 로그 tail 탭

#### 2-4. 명령어 히스토리 & 통계
- 앱 자체 명령어 히스토리 DB (셸 history와 별도)
- **자주 쓰는 명령어 Top 랭킹** (일/주/월별)
- 명령어 검색 (fuzzy search)
- 디렉토리별, SSH 호스트별 명령어 분류
- 명령어 북마크 (자주 쓰는 명령어 즐겨찾기)
- 실행 시간 기록 (언제 실행했는지, 얼마나 걸렸는지)

### P1 — MVP 직후 추가

#### 2-5. 컨텍스트 워크스페이스
- 프로젝트별 앱 세트 전환
- "UCWorks" 워크스페이스 활성화 → SmarTerm 세션 복원 + IntelliJ + Chrome 특정 URL 자동 오픈
- macOS Accessibility API + AppleScript로 외부 앱 제어

#### 2-6. 스마트 페이스트
- 붙여넣기 시 컨텍스트 감지하여 자동 변환
- JSON 문자열 → pretty print 옵션
- 여러 줄 명령어 → 위험 명령어 감지 경고
- SQL 쿼리 → 포맷팅

---

## 3. UX 플로우

### SSH 자동 저장 플로우
```
유저: ssh deploy@10.0.1.50 -p 2222 [Enter]
  ↓
[접속 성공 감지]
  ↓
┌─────────────────────────────────────────┐
│ 💾 새로운 SSH 연결이 감지되었습니다       │
│                                         │
│ deploy@10.0.1.50:2222                   │
│                                         │
│ 이름: [UCWorks Dev Server        ]      │
│ 그룹: [🏢 회사 서버        ▾]           │
│                                         │
│        [다시 묻지 않기]  [취소]  [저장]   │
└─────────────────────────────────────────┘
  ↓ 저장 클릭
[사이드바 SSH 목록에 추가됨]
  ↓
다음부터 사이드바에서 "UCWorks Dev Server" 클릭 → 바로 접속
```

### 세션 북마크 플로우
```
유저: 탭 4개 열어놓고 작업 중
  - 탭1: ~/projects/ucworks-api (로컬)
  - 탭2: ssh deploy@api-server (SSH)
  - 탭3: ssh deploy@db-server (SSH)
  - 탭4: ~/projects/ucworks-api/logs (tail -f)
  ↓
Cmd+Shift+S → "세션 저장" 다이얼로그
  ↓
이름: "UCWorks 풀스택 개발" 입력 → 저장
  ↓
다음날 출근 → SmarTerm 열고 사이드바에서
"UCWorks 풀스택 개발" 클릭
  ↓
탭 4개가 동일한 배치로 복원됨
(SSH는 자동 재접속, 로컬 탭은 해당 디렉토리로 이동)
```

---

## 4. 기술 아키텍처

### 4-1. 기술 스택

| 레이어 | 기술 | 이유 |
|--------|------|------|
| **앱 프레임워크** | Swift + SwiftUI | macOS 네이티브, 성능, 접근성 API |
| **터미널 엔진** | SwiftTerm (오픈소스) | xterm 호환 터미널 에뮬레이터 라이브러리. 처음부터 PTY/ANSI 파싱 안 만들어도 됨 |
| **GPU 렌더링** | Metal (선택) | 대량 출력 시 성능. 초기엔 SwiftTerm 기본 렌더러로 충분 |
| **로컬 DB** | SQLite (via GRDB.swift) | 명령어 히스토리, SSH 연결 정보, 세션 북마크 저장 |
| **SSH 파싱** | 자체 파서 | ~/.ssh/config 파싱 + ssh 명령어 인자 파싱 |
| **빌드** | Xcode + SPM | 표준 macOS 앱 빌드 |

### 4-2. 핵심 모듈 구조

```
SmarTerm.app/
├── SmarTermEngine/              # SwiftTerm 래핑, PTY 관리
│   ├── SmarTermSession.swift       # 개별 터미널 세션
│   ├── SessionManager.swift     # 탭/분할 관리
│   └── OutputInterceptor.swift  # 출력 스트림 감시 (SSH 감지용)
│
├── SSHManager/              # SSH 자동 감지 & 관리
│   ├── SSHDetector.swift        # ssh 명령어 입력 감지
│   ├── SSHConfigParser.swift    # ~/.ssh/config 읽기
│   ├── SSHConnection.swift      # 저장된 연결 모델
│   └── SSHSidebar.swift         # 사이드바 UI
│
├── SessionBookmark/         # 세션 북마크
│   ├── BookmarkManager.swift    # 스냅샷 저장/복원
│   ├── BookmarkModel.swift      # 세션 상태 모델
│   └── BookmarkUI.swift         # 저장/복원 UI
│
├── CommandHistory/          # 명령어 히스토리 & 통계
│   ├── HistoryDB.swift          # SQLite 저장/조회
│   ├── CommandStats.swift       # 통계/랭킹 계산
│   ├── CommandSearch.swift      # fuzzy 검색
│   └── StatsView.swift          # 통계 대시보드 UI
│
├── UI/                      # 메인 UI
│   ├── MainWindow.swift         # 메인 윈도우 (탭바 + 사이드바 + 터미널)
│   ├── TabBar.swift             # 탭 관리 UI
│   ├── SplitView.swift          # 분할 패널
│   ├── Sidebar.swift            # 사이드바 (SSH, 북마크, 히스토리)
│   └── SettingsView.swift       # 설정
│
└── Storage/                 # 데이터 레이어
    ├── Database.swift           # SQLite 초기화/마이그레이션
    └── Models.swift             # DB 모델
```

### 4-3. SSH 감지 메커니즘

```
유저 입력 → PTY로 전달
      ↓
OutputInterceptor가 입력 스트림 감시
      ↓
정규식 매칭: /^ssh\s+(.+)/
      ↓
명령어 파싱: user, host, port, identity file 추출
      ↓
PTY 출력 감시: 프롬프트 변경 or "Last login" 등으로 접속 성공 판단
      ↓
SSHDetector → SSHManager에 새 연결 알림
      ↓
기존 저장된 연결과 비교 (host+user+port 매칭)
      ↓
새 연결이면 → 저장 토스트 표시
이미 있으면 → 조용히 pass
```

---

## 5. DB 스키마 (SQLite)

```sql
-- SSH 연결 정보
CREATE TABLE ssh_connections (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,              -- 별칭
    host        TEXT NOT NULL,
    port        INTEGER DEFAULT 22,
    username    TEXT NOT NULL,
    identity_file TEXT,                     -- SSH 키 경로
    group_name  TEXT DEFAULT 'default',     -- 그룹/폴더
    memo        TEXT,
    last_connected_at DATETIME,
    connect_count INTEGER DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 세션 북마크
CREATE TABLE session_bookmarks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    snapshot    TEXT NOT NULL,              -- JSON: 탭 배치, cwd, SSH 상태
    is_auto     BOOLEAN DEFAULT FALSE,     -- 자동저장 여부
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 명령어 히스토리
CREATE TABLE command_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    command     TEXT NOT NULL,
    cwd         TEXT,                       -- 실행 디렉토리
    ssh_connection_id INTEGER,              -- SSH 접속 중이었으면
    exit_code   INTEGER,
    duration_ms INTEGER,                    -- 실행 시간
    executed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ssh_connection_id) REFERENCES ssh_connections(id)
);

-- 명령어 즐겨찾기
CREATE TABLE command_bookmarks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    command     TEXT NOT NULL,
    label       TEXT,                       -- 사용자 지정 라벨
    group_name  TEXT DEFAULT 'default',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 인덱스
CREATE INDEX idx_history_command ON command_history(command);
CREATE INDEX idx_history_executed ON command_history(executed_at);
CREATE INDEX idx_history_cwd ON command_history(cwd);
CREATE INDEX idx_ssh_host ON ssh_connections(host, username, port);
```

---

## 6. 개발 로드맵

### Phase 1: 터미널 기본 (4~6주)
- [ ] SwiftTerm 통합, PTY 세션 관리
- [ ] 탭 UI (생성, 닫기, 전환)
- [ ] 분할 패널 (수평/수직 split)
- [ ] 테마 시스템 (다크/라이트 + 커스텀)
- [ ] 폰트 설정, 한글 렌더링 확인
- [ ] 기본 키바인딩 (복사, 붙여넣기, 탭 전환)

### Phase 2: SSH 자동 감지 (3~4주)
- [ ] 입력 스트림 인터셉터 구현
- [ ] SSH 명령어 파서 (user, host, port, key 추출)
- [ ] 접속 성공 감지 로직
- [ ] SSH 연결 저장 UI (토스트 + 다이얼로그)
- [ ] 사이드바 SSH 목록
- [ ] ~/.ssh/config 임포트
- [ ] 클릭으로 재접속

### Phase 3: 세션 북마크 (2~3주)
- [ ] 세션 상태 스냅샷 (탭 배치, cwd, SSH 상태)
- [ ] 저장 다이얼로그 (Cmd+Shift+S)
- [ ] 복원 로직 (탭 재생성 + SSH 재접속 + cd)
- [ ] 자동 저장 (앱 종료 시)
- [ ] 사이드바 북마크 목록

### Phase 4: 명령어 히스토리 & 통계 (2~3주)
- [ ] 명령어 캡처 → SQLite 저장
- [ ] 검색 UI (Cmd+R 또는 Cmd+Shift+H)
- [ ] 자주 쓰는 명령어 Top N 대시보드
- [ ] 디렉토리별, 호스트별 분류 뷰
- [ ] 명령어 즐겨찾기
- [ ] 실행 시간 통계

### Phase 5: 폴리싱 & 출시 (2~3주)
- [ ] 설정 화면 (단축키, 테마, 일반)
- [ ] 온보딩 (첫 실행 시 가이드)
- [ ] Homebrew cask 배포
- [ ] 앱 아이콘 & 브랜딩
- [ ] 랜딩 페이지
- [ ] GitHub 공개 (오픈소스 여부 결정)

**총 예상: 약 13~19주 (3~5개월)**

---

## 7. 경쟁 비교

| 기능 | iTerm2 | Warp | SmarTerm |
|------|--------|------|-------|
| 터미널 기본 | ✅ 최고 | ✅ | ✅ |
| SSH 자동 감지/저장 | ❌ | ❌ | ✅ |
| 세션 북마크 (이름 붙여 저장/복원) | ❌ (프로필만) | △ (Launch Config) | ✅ |
| 명령어 통계/랭킹 | ❌ | ❌ | ✅ |
| 스마트 페이스트 | ❌ | △ (일부) | 🔜 P1 |
| 컨텍스트 워크스페이스 | ❌ | ❌ | 🔜 P1 |
| AI 기능 | ❌ | ✅ | 🔜 P2 |
| 가격 | 무료 | 프리미엄 | TBD |

---

## 8. 리스크 & 의사결정 포인트

| 리스크 | 대응 |
|--------|------|
| SwiftTerm 성능/호환성 한계 | 초기에 집중 검증. 문제 시 Alacritty(Rust) 포크 고려 |
| SSH 접속 성공 감지 정확도 | 프롬프트 변경 + Last login + exit code 복합 판단 |
| 기존 터미널 앱 대비 기본 기능 부족 | Phase 1에서 최소 기능만 확보, 차별화 기능으로 승부 |
| 1인 개발 속도 | MVP는 핵심 3개 기능에만 집중, 완성도보다 차별점 우선 |
| 오픈소스 vs 유료 | MVP는 무료 배포로 유저 확보, 이후 프로/팀 기능으로 수익화 |

---

## 9. 기술 의사결정 메모

### SwiftTerm을 선택한 이유
- Swift 네이티브 → SwiftUI와 자연스러운 통합
- xterm 호환 → 대부분의 터미널 앱과 동일한 호환성
- Miguel de Icaza(Xamarin 창시자)가 관리하는 비교적 신뢰할 수 있는 프로젝트
- MIT 라이선스 → 상용화 가능
- 대안: Alacritty(Rust) 포크는 성능 최고지만 Swift/SwiftUI 통합 비용이 큼

### SQLite를 선택한 이유
- 서버 불필요, 로컬 저장
- 명령어 히스토리 수만~수십만 건 처리에 충분
- GRDB.swift로 Swift와 깔끔한 통합
- 대안: Core Data는 오버킬, JSON 파일은 검색 성능 부족

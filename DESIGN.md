# DESIGN.md — CommonGround UI·UX Design Specification

> **기준일**: 2026-12-05 (KST) · **최종 기준 원천**: `docs/sdd/ ← design.md` (460줄) & `TalkFile_CommonGround_Design.pdf` (14p)  
> **상태·권한 기준**: `ARCHITECTURE.md` / `docs/sdd/ ← development.md` (화면이 서버 상태를 추측하거나 낙관적으로 상향하지 않는다.)

---

## 1. 디자인 철학 및 핵심 사용자 행동

- **핵심 철학**: 가짜 에이전트 대화를 연출하지 않고, **“무엇이 바뀌었는가 · 누가 어떤 원문 근거로 영향받는가 · 지금 사람이 무엇을 확인해야 하는가”**를 표와 근거 카드 중심으로 정직하게 보여준다.
- **핵심 3행동**: ① 현재 계약과 변경안 비교 → ② 소비자별 영향·원문 근거·자료 부족(`unknown`) 확인 → ③ 변경안 승인으로 실제 수신함 항목 생성 및 후속 추적.
- **시각 톤**: 밝은 고대비 워크스페이스(전체 앱을 검은 터미널 콘솔로 만들지 않고, 작은 monospace 로그에만 터미널 톤 사용). 색은 보조 수단이며 **모든 상태에 텍스트를 병기**한다.

---

## 2. 정보 구조 (IA) 및 레이아웃

| 경로 | 사용자 목적 | 핵심 요소 |
| --- | --- | --- |
| `/` | 제품 소개 · 체험 진입 | `예시 프로젝트로 체험` 주 버튼 |
| `/demo` | **심사 3단계 경로** | 예시 로드 → 실제 AI 분석 → 승인 & 수신함 생성 |
| `/connect` | 실제 팀 owner 토큰 연결 | password 입력 (`프로젝트 owner 토큰을 입력하세요`), `/demo` 미요구 |
| `/projects/[id]/overview` | 현재 합의 · 미해결 변경 파악 | active 버전, 검토할 변경, 응답·확인 대기 목록 |
| `/projects/[id]/contracts` | 계약 목록 · 구조 diff 비교 | active vs 제안, `DiffTable`(경로/이전 값/제안 값/종류) |
| `/projects/[id]/changes/[changeId]` | 변경 판단 · 수신자(`#recipients`) · 승인/활성화 | 중앙 2열(좌: 변경·근거 / 우: 결정·응답 상태) |
| `/projects/[id]/agents` | 등록 생산자·소비자 · 자료 범위 | 마지막 명시적 활동, 등록 작업, coverage |

- **데스크톱 레이아웃**: 상단 프로젝트 바(`CommonGround`, 프로젝트명, 실제/예시 배지) + 좌측 4항목 내비(`개요`, `계약`, `변경`, `에이전트`) + 중앙 작업 영역(`max-width: 1120px`). P0는 `overview`/`contracts`/`agents`를 변경 상세의 탭/섹션으로 통합 허용.
- **탐색 규칙**: 모든 핵심 이동은 같은 탭에서 수행(새 창/팝업 금지). 잘못된 프로젝트 ID는 404 + 예시 복귀 링크.

---

## 3. 디자인 토큰 (`design.md` §5)

| 토큰 | 값 | 용도 |
| --- | --- | --- |
| `color.background` | `#F5F7FA` | 전체 배경 |
| `color.surface` | `#FFFFFF` | 카드 · 입력 영역 |
| `color.navy` | `#12243A` | 제목 · 상단 · 주요 텍스트 |
| `color.text` | `#24354B` | 본문 (`15–16px`, `line-height >= 1.5`) |
| `color.muted` | `#526174` | 부가 설명 |
| `color.border` | `#D8E0E8` | 구획 · 표 · 입력 경계 |
| `color.teal` / `color.tealSoft` | `#087F8C` / `#E8F6F6` | 주 행동 · 선택 상태 |
| `color.warning` / `color.warningSoft` | `#8A4B08` / `#FFF4DF` | 확인 필요 (`possible`, `unknown`, 대기) |
| `color.danger` | `#B42318` | 실패 · 차단 |
| `color.success` | `#166534` | 담당자 확인 완료 |
| `radius.card` / `radius.control` | `12px` / `8px` | 카드 / 버튼·입력 |
| `space.base` | `4px` | `8 · 12 · 16 · 24 · 32px` 간격 체계 |

- **타이포그래피**: 페이지 제목 `24–28px`, 카드 제목 `17–18px`, 본문 `15–16px`, 코드·JSON pointer·revision·시각은 시스템 `monospace`.

---

## 4. 공통 컴포넌트 계약 (10종)

| 컴포넌트 | 책임 | 금지 사항 |
| --- | --- | --- |
| `ProjectShell` | 프로젝트 문맥·상단 배지·내비 | 계약 상태 계산 |
| `VersionBanner` | `active`와 `proposed` 명확 구별 | 승인 버전을 `active`로 추정 |
| `ChangeEditor` | 일반 `textarea` 2개 + 입력 오류 표시 | rich-text, `contenteditable` |
| `DiffTable` | 경로·이전 값·제안 값·종류 표 | 문자열 유사도로 rename 확정 |
| `ImpactList` | 소비자별 판정·근거·조사 범위(`등록된 N개 작업 기준`) | 미등록 소비자 안전 판정, `%` 정확도 표시 |
| `EvidenceCard` | 순서 고정: `판단 → 원문 → 출처 → 자료 범위 → 다음 확인` | 가짜 파일 링크 생성, 원문과 모델 요약 혼재 |
| `RecipientTable` | 생성·수신 확인·대응·보고·담당자 확인 단계 분리 | 여러 상태를 초록 체크 하나로 합침 |
| `DecisionPanel` | 서버 준비 조건 기반 승인·거절·활성화 & 차단 사유 | 클라이언트 정책 우회 |
| `EventList` | `event_seq` 순 사실 기록 (`시각 · 주체 · 행동 · 대상 · 결과`) | 가짜 에이전트 대화, 타이핑 애니메이션 |
| `InlineError` | 해결 행동 우선 + 오류 원문 펼침 | 오류 시 입력값 삭제 |

---

## 5. 정식 상태·판정·`/demo` 3단계 문구 규칙

### 상태 및 판정 한글 표기
- **변경 상태**: `draft`=`초안` · `analyzed+succeeded`=`분석 완료` · `approved`=`승인됨` · `activated`=`활성화됨` · `rejected`=`거절됨` · `cancelled`=`취소됨` · `stale`=`재분석 필요`. (`적용 중` 배지는 `approved_version_id == active_version_id`일 때만!)
- **수신자 상태**: `pending`=`응답 대기` · `acknowledged`=`수신 확인` · `in_progress`=`대응 중` · `blocked`=`차단됨` · `reported`=`결과 보고` · `confirmed`=`담당자 확인`.
- **영향 판정**: `affected`=`수정 영향 확인` · `possible`=`영향 가능성` · `unknown`=`자료 부족` · `no_evidence`=`등록 정보에서 연관 미발견`.
- **금지 문구**: `전체 영향 없음`, `모든 에이전트 안전`, `100% 호환`, `정확도 XX%`, `전달 완료`/`상대가 수락`/`배포 완료`(승인 직후), `자동 검증 완료`(`confirmed` 대체 금지).

### `/demo` 3단계 심사 경로 계약 (`design.md` §9)
- 상단 표시: `예시 프로젝트 · AI 분석은 실제 실행됩니다` / 보조 설명: `소비자와 코드 자료는 준비된 예시입니다. 실제 외부 에이전트 접속과 구분됩니다.`
- **단계 1 (예시 불러오기)**: 주 버튼 `예시 프로젝트로 체험` → Fixture A(`user.read` `name → fullName`) + 5역할 로드. 입력 placeholder: `현재 계약 JSON`(읽기 전용, `적용 중 v1`), `변경할 계약 JSON`(편집 가능, `제안 초안 · 승인 시 버전 생성`), `변경 이유를 입력하세요`.
- **단계 2 (실제 분석 실행)**: 주 버튼 `변경 영향 분석` → 실행 중 비활성화 + `변경과 등록 자료를 분석하는 중` → 같은 화면에 diff·판정·원문 근거 한 줄·확인 질문 표시(실패 시 오류 + `다시 분석`).
- **단계 3 (검토 후 승인)**: 주 버튼 `검토한 대상에게 변경 요청 등록` (설명: `승인하면 확인 요청이 수신함에 생성됩니다. 적용 중인 계약은 유지됩니다.`) → 완료 문구 `승인 완료 · 확인 요청 {N}개 생성 · 적용 중인 계약 v1 유지` + 실제 수신자 행(`응답 대기`).

---

## 6. 접근성 · 모바일(390px) · 오류 상태 규칙

- **네이티브 컨트롤**: 필수 입력은 `input`/`textarea`(고유 `placeholder` + 연결 `label`), 행동은 `button`(높이 `>= 44px`, 위험·일반 행동 간격 `>= 12px`), 이동은 `a`, 선택은 `aria-pressed` 버튼 그룹. 핵심 경로에 `select`·`contenteditable`·canvas·드래그·hover-only 금지.
- **라이브 리전 & 포커스**: 완료는 `aria-live="polite"`, 오류는 `role="alert"`. 오류 발생 시 포커스를 페이지 상단으로 강제 이동하지 않음. 복사 실패해도 텍스트 직접 선택 가능.
- **모바일 (`390px`)**: 768px 미만에서 좌측 내비 → 상단 단순 링크(모든 핵심 탭이 가려지지 않게 줄바꿈/접근 보장), 변경 전후 입력 세로 스택, 수신자 표 → 카드형 전환, 페이지 전체 가로 스크롤 `0` (`overflow-wrap: anywhere`, JSON/로그만 내부 스크롤).
- **시뮬레이션 구분**: 예시 응답 재현 버튼 추가 시 `예시 응답 재현` 및 `simulated` 배지를 유지하고 실제 MCP 이벤트와 합산하지 않는다.

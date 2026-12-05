# REQUIREMENTS.md — CommonGround Product & SDD Requirements

> **기준일**: 2026-12-05 (KST) · **최종 기준 원천**: `docs/sdd/ ← development.md` (v1.0), `docs/design.md`, `참가자 가이드.pdf`, `1403 PM 의견 정리.md`  
> **상세 SDD 참조**: `docs/sdd/01_CONSTITUTION.md`, `02_REQUIREMENTS_SPEC.md`, `06_VERIFICATION_AND_EVAL_SPEC.md`

---

## 1. 제품 목표 및 해커톤 심사 정렬

- **목표**: 여러 개발자(또는 1~2인 멀티 에이전트 빌더)의 코딩 에이전트가 같은 규약을 기준으로 작업하고, 규약이 변경될 때 **영향 분석 → 사람 승인 → 수신함 생성 → 반영 보고 → 담당자 확인 → 규약 활성화**를 사실 기반으로 추적하는 웹 + MCP 협업 플랫폼 **CommonGround**를 배포한다.
- **심사 공식**: `(A. 기획 의도대로 작동 + B. 사용자 확장성 + C. 생산성 임팩트) × D. 주제 적합성(1~10)` (창업가·엔지니어·투자자 AI 심사관 각 3회 + 오거나이저 수동 검수, 공식 루브릭: `https://web-three-steel-62.vercel.app/rubric`).
- **제출 필수 조건**: `localhost` 불가 → 외부 접속 가능한 Vercel URL + 소개 영상.

---

## 2. 핵심 기능 요구사항 (P0 Must-Have)

### 2.1 브라우저 3단계 심사 경로 (`/demo`, `REQ-DEMO-01~04`)
1. **로그인 없는 격리 체험**: `/`의 `예시 프로젝트로 체험` 클릭 시 브라우저별 독립 프로젝트와 HttpOnly 쿠키 세션을 발급해 방문자 간 데이터가 섞이지 않는다.
2. **편집 가능한 제안 초안**: 활성 계약(`적용 중 v1`)은 읽기 전용, 제안 계약(`제안 초안 · 승인 시 버전 생성`)과 변경 이유는 편집 가능하며 수정 내용이 실제 서버 분석에 반영된다.
3. **실제 AI 영향 분석**: `변경 영향 분석` 클릭 시 구조 diff + 실제 AI 의미 분석 + 서버 인용 검증 결과를 같은 화면에 표시한다. AI 실패를 고정 성공 응답으로 감추지 않는다.
4. **승인 및 DB 수신함 생성**: `검토한 대상에게 변경 요청 등록` 클릭 시 기본 수신 대상(직접 영향 3명 + 자료 부족 Export = 4명, 응답 값 동적 렌더링)으로 불변 후보 버전과 수신함 항목을 원자 생성하며, 활성 계약 `v1`은 유지한다.

### 2.2 규약 & 하이브리드 영향 분석 (`REQ-CON-01~03`, `REQ-ANA-01~06`)
- **소형 `ContractDocument` 형식**: `contractKey`, `method`, `path`, `description`, `responseSchema`(object/primitive, 최대 깊이 5)만 지원. `$ref`·외부 URL·조합 스키마는 `422 UNSUPPORTED_CONTRACT`로 명확 거절.
- **입력 상한 명시**: 작업 `<= 12`개, 작업당 코드 조각 `<= 4`개(각 `<= 4,000자`), 전체 텍스트 `<= 30,000자`. 초과 시 몰래 자르지 않고 `413 INPUT_TOO_LARGE` 반환.
- **4단계 정직한 판정**:
  - `affected` (`수정 영향 확인`): 등록 참조 + 구조 변경 또는 검증된 코드 근거
  - `possible` (`영향 가능성`): 의미상 관련, 추가 확인 필요
  - `unknown` (`자료 부족`): 의존성 선언·코드·설명 부재 → **기본 확인 대상에 포함**
  - `no_evidence` (`등록 정보에서 연관 미발견`): 제공 범위 한정 결과 (전체 안전 단정 금지)
- **근거 검증**: 입력 `analyzedTaskIds` 전수 1회 포함 + `sourceId`/`quote`/`lineStart..lineEnd`/`sourceHash` 원문 일치 검증. 불일치 시 `502 AI_OUTPUT_INVALID` 및 승인 차단.
- **Stale 분석 차단**: 입력(`proposal_revision`)이나 작업/규약(`context_revision`)이 바뀐 뒤 이전 분석으로 승인 시 `409 STALE_ANALYSIS`.

### 2.3 승인 · 수신함 · 보고 · 확인 · 활성화 (`REQ-APP`, `REQ-INB`, `REQ-ACT`)
- **수신 계획 검증**: `affected`/`possible`/`unknown` 작업은 수신 계획에 1회 포함 또는 사유 있는 `excludedFindings`에 1회 기재 필수(소유자 불일치·중복·무사유 누락 거절).
- **원자성 & 멱등성**: 동일 규약 `approved` 최대 1개, `Idempotency-Key` 동일 요청 재반환 / 다른 본문 `409 IDEMPOTENCY_MISMATCH`.
- **순수 조회 수신함**: `GET /inbox`·`get_inbox` 호출만으로 `acknowledged` 전이나 감사 이벤트 생성 금지.
- **보고와 확인 분리** *(3시간 축소 모드 시 미완 항목은 “제출 범위 제외” 명시)*:
  - 에이전트 `respond_to_change` (`acknowledge|start|block|resume`) 및 `report_completion` (`reported` + 서버 `report_hash`).
  - `owner`만 최신 `reportHash` 일치 조건으로 `confirmed` 확정 또는 `request-changes`(`review_note` 보존, `in_progress` 복귀).
  - `owner`만 필수 수신자 전원 확인 + `blocked` 없음 + 기준/컨텍스트 불변 조건에서 `activate` 실행.

### 2.4 원격 MCP & 인증 격리 (`REQ-MCP-01~02`, `REQ-AUTH-01`)
- `/api/mcp`에 에이전트 10종 도구 노출 (`register_agent`, `get_context`, `register_task`, `propose_change`, `analyze_change`, `get_inbox`, `respond_to_change`, `report_completion`, `get_change`, `get_updates`).
- 사람 전용 6개 동작(`approve`, `reject`, `cancel`, `confirm`, `request-changes`, `activate`)은 MCP 도구로 **절대 미노출**.
- 프로젝트 A 토큰으로 프로젝트 B 리소스 접근 시 존재를 숨기는 일관된 `404`.
- 두 독립 클라이언트 A·B 교차 연결 smoke test 통과 전에는 멀티 클라이언트 연결 완료를 주장하지 않는다.

---

## 3. 표준 테스트 Fixture 및 확장 시나리오

1. **Fixture A (`user.read` `name → fullName`) — 기본 심사 경로**:
   - `Frontend`(`user.name`), `Backend`(`name: user.name`), `Testing`(`body.name`) = `affected`
   - `Auth`(`auth.session`, `session.userId`) = `no_evidence` (등록 범위 한정)
   - `Export`(의존성 미선언·코드 없음) = `unknown` → 기본 수신 계획 4명 포함
2. **Fixture B (`amount` 단위 원 → 천 원) — AI 의미 분석 검증**:
   - 필드명·타입(`number`) 유지, `description` 및 변경 이유로 단위 변경 전달 + 소비 코드 `body.amount + "원"` → AI가 의미/표시 영향(`possible`/`affected`)과 근거 설명.
3. **확장 프리셋 옵션 (`GOV-02`, PM 의견 반영)**:
   - P0 핵심 완주 후 1~2인 빌더·비개발(요금제/정책 변경) 확장성(`B`) 어필용 보조 프리셋 제공 가능(단, `/demo` 기본 경로는 Fixture A 고정).

---

## 4. 완료 기준 (Definition of Done) & Non-Goals

### 핵심 인수 기준
- 단위 `U01–U08`, 통합 `I01–I15`, 브라우저 E2E `E2E-01~15` (390px 모바일 + 키보드 + 콘솔 오류 0건 + 새로고침 영속성), MCP `MCP-T01~06` 통과.
- 팀 외부 참가자 최소 3명 대상 비교 관찰(수동 vs 일반 AI vs CommonGround) 기록 또는 미측정 명시.
- 실제 실행한 검증 명령·환경·결과만 보고하며, 미측정 수치·보정 없는 `%` 신뢰도·가짜 안전 판정 금지.

### 명시적 Non-Goals (하지 말 것)
- 전체 저장소 자동 인덱싱, 자동 에이전트 기동/깨우기, 서버 임의 코드 실행, 자동 Git 병합·배포
- 완전한 OpenAPI / `$ref`, GitHub App/Slack/Agent Mail 외부 발송, Realtime/WebSocket 채팅, Redis/별도 큐, 벡터 DB, OAuth/소셜 로그인/결제/파일 업로드, ReactFlow/Canvas 필수 의존

### 3시간 미만 축소 기준 (`development.md` §21)
- **제외 우선순위**: 그래프 → 별도 에이전트 관리 페이지 → 자유 ADR 레지스트리 → 2차 시나리오 장식 → 외부 연동.
- **절대 축소 금지**: 실제 AI 호출·인용 검증, 승인≠활성화, DB 수신함·세션 격리, 권한 검사, 오류 표시, 배포 URL 3단계 확인.

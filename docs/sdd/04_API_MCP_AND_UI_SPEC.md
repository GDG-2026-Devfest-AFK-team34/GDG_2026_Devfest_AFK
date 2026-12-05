---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - CommonGround
  - SDD
  - API
  - MCP
  - UI
---

# 04. Interface Contract Spec — REST `/api/v1`, MCP `/api/mcp` & UI/UX

> 상위 인덱스: [[00_SDD_INDEX]] · 아키텍처/타입: [[03_ARCHITECTURE_AND_DATA_SPEC]]  
> 근거: `CommonGround_Dev_Pack/docs/development.md` §10–12, §15–16 · `docs/design.md` §3–18 (`TalkFile_CommonGround_Design.pdf`)

## 1. REST API 계약 (`/api/v1`, `API-01`)

### 1.1 공통 규약
- **성공 응답 Envelope**: `{ "data": ..., "meta": { "requestId": "..." } }` (모든 수정 응답은 최신 `revision` 포함; 분석 성공 등 주 엔티티 외 변경 시 `changeRevision` 함께 반환).
- **오류 응답 Envelope**: `{ "error": { "code": "...", "message": "...", "retryable": boolean, "details": {} }, "meta": { "requestId": "..." } }`.
- **헤더/규칙**: 쓰기 요청은 `Idempotency-Key` 수신, 기존 행 수정은 `expectedRevision` 필수, 프로젝트 개인 데이터 응답은 `Cache-Control: no-store`, owner 쓰기 요청은 Origin 동일 출처 검사 적용.
- **Handler 파이프라인**: `Zod 입력 검증 → AuthContext 확정 → Domain Service 호출 → DTO 응답`.

### 1.2 엔드포인트 목록 (21개)

| Method · Path | 권한 | 핵심 입력 | 결과 |
| --- | --- | --- | --- |
| `POST /api/v1/demo/session` | 공개(제한) | `scenarioKey` | 격리 프로젝트 + HttpOnly 세션 쿠키 |
| `POST /api/v1/session/connect` | owner 토큰 | `token` | 토큰 연결 웹 세션 |
| `GET /api/v1/projects/:projectId/context` | owner/agent | 없음 | 활성 규약·승인 후보·작업 스냅샷 (순수 조회) |
| `POST /api/v1/agents/register` | agent | `displayName`, `program` | 자기 에이전트 등록 / 기존 ID |
| `POST /api/v1/tasks` | owner/agent | `title`, `description`, `contractRefs`, `snippets` | 작업 생성 (`context_revision++`) |
| `PATCH /api/v1/tasks/:taskId` | 소유자/owner | `expectedRevision`, 수정 필드 | 작업 수정 (`revision++`, `context_revision++`) |
| `GET /api/v1/contracts/:contractId` | owner/agent | 없음 | 활성·후보·버전 이력 |
| `POST /api/v1/changes` | owner/agent | `contractId`, `baseVersionId`, `proposedBody`, `reason` | `draft` 생성 |
| `PATCH /api/v1/changes/:changeId` | 제안자/owner | `expectedRevision`, `proposedBody`, `reason` | `draft`, `revision++`, `proposal_revision++`, 기존 분석 `stale` |
| `POST /api/v1/changes/:changeId/analyze` | 제안자/owner | `expectedRevision` | 분석 결과 (`analysis`, `changeRevision`) |
| `GET /api/v1/changes/:changeId` | owner/agent | 없음 | 변경 상세 · 분석 · 수신자 목록 |
| `POST /api/v1/changes/:changeId/approve` | **owner 전용** | `analysisId`, `expectedRevision`, `recipientPlan`, `excludedFindings` | `approved` + 후보 버전 + 수신함 원자 생성 |
| `POST /api/v1/changes/:changeId/reject` | **owner 전용** | `expectedRevision`, `reason` | `rejected` |
| `POST /api/v1/changes/:changeId/cancel` | 제안자/owner | `expectedRevision`, `reason` | `cancelled` |
| `GET /api/v1/inbox` | agent | `limit` | 자기 수신함 스냅샷 (**순수 조회**, 상태·이벤트 불변) |
| `POST /api/v1/recipients/:recipientId/respond` | 해당 agent | `action` (`acknowledge\|start\|block\|resume`), `expectedRevision`, `reason?` | 수신자 상태 전이 |
| `POST /api/v1/recipients/:recipientId/report` | 해당 agent | `expectedRevision`, `targetContractVersionId`, `resolution`, `summary`, `commitRef?`, `testCommand?`, `testOutputExcerpt?`, `changedPaths`, `limitations` | `reported` + 서버 `report_hash` 계산 |
| `POST /api/v1/recipients/:recipientId/confirm` | **owner 전용** | `expectedRevision`, `reportHash`, `note?` | `confirmed` (`reportHash` 일치 필수) |
| `POST /api/v1/recipients/:recipientId/request-changes` | **owner 전용** | `expectedRevision`, `reason` | `in_progress` + `review_note` 보존 |
| `POST /api/v1/changes/:changeId/activate` | **owner 전용** | `expectedRevision` | `activated` + `contracts.active_version_id` 전환 |
| `GET /api/v1/events` | owner/agent | `afterCursor` (기본 `"0"`), `limit` | `event_seq > afterCursor` 오름차순 + `nextCursor`, `hasMore` |
| `GET /api/v1/health` | 공개 | 없음 | 비민감 헬스 상태만 반환 |

### 1.3 표준 오류 코드 매핑 (19종)

| HTTP | `code` | 클라이언트 대응 |
| :---: | --- | --- |
| `400` | `INVALID_INPUT` | 해당 입력 필드 오류 안내 (입력값 유지) |
| `401` | `UNAUTHENTICATED` | 토큰·세션 재확인 |
| `403` | `FORBIDDEN` | 필요한 역할(owner/해당 agent) 표시 |
| `404` | `NOT_FOUND` | 존재하지 않거나 타 프로젝트 리소스(존재 은폐) |
| `409` | `REVISION_CONFLICT` / `STALE_ANALYSIS` / `ACTIVE_VERSION_CHANGED` / `APPROVED_CHANGE_EXISTS` / `IDEMPOTENCY_MISMATCH` / `REQUEST_IN_PROGRESS` / `RECIPIENTS_NOT_CONFIRMED` / `CONTEXT_CHANGED` / `INVALID_STATE` | 각 원인별 재조회·재분석·차단 사유 표시 |
| `413` | `INPUT_TOO_LARGE` | 분석 입력 범위 축소 안내 |
| `422` | `UNSUPPORTED_CONTRACT` | 소형 `ContractDocument` 지원 범위 안내 (`$ref` 불가) |
| `429` | `RATE_LIMITED` | 재시도 가능 시각 안내 |
| `502` / `503` / `504` | `AI_OUTPUT_INVALID` / `AI_UNAVAILABLE` / `AI_TIMEOUT` | 실패 명시 + `다시 분석` 버튼 (가짜 성공 금지) |

---

## 2. MCP 인터페이스 계약 (`/api/mcp`, `MCP-01`)

- **엔드포인트**: `https://<배포주소>/api/mcp` (`mcp-handler` 2.x stateless 원격 MCP).
- **인증**: `Authorization: Bearer <AGENT_TOKEN>` → `resolveAgentAuth`가 `AuthContext` 확정.
- **응답 형식**: `structuredContent` + 텍스트 요약 `content` 병행; 업무 오류 시 `isError: true` + 기계 판독 `code` 반환(내부 DB 오류·토큰 노출 금지).
- **권한 불변**: 사람 전용 6개 액션(`approve`, `reject`, `cancel`, `confirm`, `request-changes`, `activate`)은 MCP 도구로 **절대 노출하지 않는다**(`INV-09`).

### 2.1 에이전트 MCP 도구 (10종)

> 모든 변경 도구는 `idempotencyKey`를 공통 입력으로 받는다.

| Tool | 입력 요약 | 의미 / 서비스 호출 |
| --- | --- | --- |
| `register_agent` | `displayName`, `program`, `capabilities` | 토큰 연결 `agentId` 등록·조회 |
| `get_context` | 없음 | 활성 규약·승인 후보·작업 현재 스냅샷 (순수 조회) |
| `register_task` | `taskId?`, `expectedRevision?`, `title`, `description`, `contractRefs`, `snippets` | 자기 작업 등록·수정 (`context_revision++`) |
| `propose_change` | `contractId`, `baseVersionId`, `proposedBody`, `reason` | `draft` 변경 제안 생성 |
| `analyze_change` | `changeId`, `expectedRevision` | 하이브리드 분석 실행 (사람 승인과 별개) |
| `get_inbox` | `limit` | 자기 수신함 현재 스냅샷 (조회만으로 `acknowledged` 안 바꿈) |
| `respond_to_change` | `recipientId`, `action`, `expectedRevision`, `reason?` | `acknowledge \| start \| block \| resume` |
| `report_completion` | `recipientId`, `expectedRevision`, `targetContractVersionId`, `report` | `reported` 전이 + `report_hash` 생성 |
| `get_change` | `changeId` | 변경 상세·수신자 상태 조회 |
| `get_updates` | `afterCursor`, `limit` | 프로젝트별 `event_seq` 증분 이벤트 조회 |

### 2.2 Antigravity 클라이언트 설정 예시 (`development.md` §11.5)
```json
{
  "mcpServers": {
    "commonground": {
      "serverUrl": "https://YOUR_DEPLOYMENT/api/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_AGENT_TOKEN"
      }
    }
  }
}
```
*(토큰은 로컬 설정에만 보관, 저장소 커밋 절대 금지)*

---

## 3. UI/UX 구현 명세 (`UI-01` ~ `UI-05`)

### 3.1 정보 구조 (7개 경로, `design.md` §3)

| 경로 | 목적 | 핵심 산출물 |
| --- | --- | --- |
| `/` | 제품 소개 · 체험 진입 | `예시 프로젝트로 체험` 주 버튼 |
| `/demo` | **심사 3단계 경로** | 예시 로드 → 실제 AI 분석 → 승인 & 수신함 생성 |
| `/connect` | 실제 팀 `owner` 토큰 연결 | password 입력(`프로젝트 owner 토큰을 입력하세요`), `/demo`에서는 미요구 |
| `/projects/[id]/overview` | 현재 합의 & 미해결 변경 요약 | active 버전, 검토할 변경, 응답·확인 대기 목록 |
| `/projects/[id]/contracts` | 규약 목록 & 구조 diff 표 | active vs 제안 버전 비교 (`경로/이전 값/제안 값/종류`) |
| `/projects/[id]/changes/[changeId]` | 변경 검토 · 수신자(`#recipients`) · 승인/활성화 | 2열 레이아웃(좌: 변경·근거 / 우: 결정·응답 상태) |
| `/projects/[id]/agents` | 등록 에이전트 & 자료 범위 | 마지막 명시적 활동, 등록 작업, coverage |

*(P0에서는 `overview`·`contracts`·`agents`를 변경 상세의 탭/섹션으로 통합 구현 허용; 모든 핵심 이동은 같은 탭 유지.)*

### 3.2 디자인 토큰 (`design.md` §5)

| 토큰 | 값 | 용도 |
| --- | --- | --- |
| `color.background` / `surface` | `#F5F7FA` / `#FFFFFF` | 전체 배경 / 카드·입력 영역 (검은 콘솔 전체 앱 금지) |
| `color.navy` / `text` / `muted` | `#12243A` / `#24354B` / `#526174` | 제목·상단 / 본문(15–16px, lh≥1.5) / 보조 설명 |
| `color.border` | `#D8E0E8` | 구획·표·입력 경계 |
| `color.teal` / `tealSoft` | `#087F8C` / `#E8F6F6` | 주 행동 · 선택 상태 |
| `color.warning` / `warningSoft` | `#8A4B08` / `#FFF4DF` | 확인 필요(`possible`, `unknown`, 대기) |
| `color.danger` / `success` | `#B42318` / `#166534` | 실패·차단 / 담당자 확인 완료 |
| `radius.card` / `control` / `space` | `12px` / `8px` / `4px` 배수 | 카드 / 버튼·입력 / `8·12·16·24·32px` |

### 3.3 공통 컴포넌트 계약 (10종, `design.md` §6)

| 컴포넌트 | 책임 | 금지 사항 |
| --- | --- | --- |
| `ProjectShell` | 프로젝트 문맥·상단 배지·내비(좌 4항목) | 계약 상태 계산 |
| `VersionBanner` | `active`와 `proposed` 버전 명확 구분 | 승인 버전을 `active`로 추정 |
| `ChangeEditor` | 일반 `textarea` 2개 + JSON 파싱 오류 표시 | rich-text, `contenteditable` |
| `DiffTable` | 경로·이전 값·제안 값·종류 표 | 문자열 유사도로 rename 확정 |
| `ImpactList` | 소비자별 판정 + 근거 + 조사 범위 표시 | 미등록 소비자 안전 판정 |
| `EvidenceCard` | `판단 → 원문 → 출처 → 자료 범위 → 다음 확인` | 가짜 파일 링크 생성 |
| `RecipientTable` | 생성/응답/보고/담당자 확인 단계 분리 표시 | 여러 상태를 초록 체크 하나로 합침 |
| `DecisionPanel` | 서버 기반 승인·거절·활성화 & 차단 사유 표시 | 클라이언트 정책 우회 |
| `EventList` | `event_seq` 순서 사실 로그 | 가짜 에이전트 대사·타이핑 효과 |
| `InlineError` | 해결 행동 우선 + 오류 원문 펼침 | 오류 시 사용자 입력 삭제 |

### 3.4 정식 한글 문구 매핑 (임의 변경 금지, `design.md` §7–9)
- **변경 상태**: `draft`=`초안` · `analyzed+succeeded`=`분석 완료` · `approved`=`승인됨` · `activated`=`활성화됨` · `rejected`=`거절됨` · `cancelled`=`취소됨` · `stale`=`재분석 필요`.
- **수신자 상태**: `pending`=`응답 대기` · `acknowledged`=`수신 확인` · `in_progress`=`대응 중` · `blocked`=`차단됨` · `reported`=`결과 보고` · `confirmed`=`담당자 확인`.
- **영향 판정**: `affected`=`수정 영향 확인` · `possible`=`영향 가능성` · `unknown`=`자료 부족` · `no_evidence`=`등록 정보에서 연관 미발견`.
- **`/demo` 3단계 필수 문구**:
  - 상단 배지: `예시 프로젝트 · AI 분석은 실제 실행됩니다`
  - 입력 placeholder: `현재 계약 JSON`, `변경할 계약 JSON`, `변경 이유를 입력하세요`
  - 주 버튼 3종: ① `예시 프로젝트로 체험` → ② `변경 영향 분석` (`변경과 등록 자료를 분석하는 중`) → ③ `검토한 대상에게 변경 요청 등록` (`승인하면 확인 요청이 수신함에 생성됩니다. 적용 중인 계약은 유지됩니다.`)
  - 완료 문구(동적 개수): `승인 완료 · 확인 요청 {N}개 생성 · 적용 중인 계약 v1 유지`

### 3.5 접근성 & 모바일 반응형 (`design.md` §16–17)
- Native `button`/`a`/`input`/`textarea` 필수, 버튼 높이 `>= 44px`, 위험·일반 행동 간격 `>= 12px`, `aria-pressed`·`aria-live="polite"`·`role="alert"` 적용.
- 핵심 경로에 `select`·`contenteditable`·canvas·드래그·hover 전용 조작 금지.
- `390px` 모바일에서 페이지 가로 스크롤 `0` (`overflow-wrap: anywhere`, JSON/로그만 내부 가로 스크롤), 768px 미만 내비 상단 링크화, 수신자 표→카드 전환.

---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - CommonGround
  - SDD
  - Requirements
---

# 02. CommonGround Requirements Specification

> 상위 인덱스: [[00_SDD_INDEX]] · 헌법: [[01_CONSTITUTION]] · 근거: `development.md` §1–4, §9, §15–16, §21–23 · `design.md` §1–3, §8–19, §21

## 1. 이해관계자 및 페르소나

| 페르소나 | 목표 | 주요 진입 경로 |
| --- | --- | --- |
| **해커톤 심사관 (Playwright AI / 오거나이저)** | 가입·설치 없이 3분 안에 실제 AI 영향 분석과 DB 수신함 생성이 동작하는지 검증 | `/` → `/demo` (정확히 3클릭) |
| **팀장 / 소유자 (`owner`)** | 변경안·영향 근거를 검토해 승인하고, 에이전트 보고를 `report_hash` 기준으로 확인한 뒤 규약 활성화 | `/connect` → `/projects/[id]/*` |
| **팀원 코딩 에이전트 (`agent`)** | 작업 시작·변경 전 최신 규약과 자기 수신함을 조회하고, 명시적 응답 및 반영 보고 제출 | MCP `/api/mcp` (Bearer 토큰) |
| **1~2인 빌더 / PM (확장 타겟, `GOV-02`)** | API 변경뿐 아니라 요금제·단위·정책 변경이 어떤 작업에 영향을 주는지 즉시 파악 | `/demo` 시나리오 전환 및 커스텀 편집 |

---

## 2. 기능 요구사항 명세 (`REQ-*`)

### A. 체험 및 3단계 심사 경로 (`REQ-DEMO`)

| ID | 우선순위 | 요구사항 | 인수 기준 (`Given / When / Then`) |
| :---: | :---: | --- | --- |
| **REQ-DEMO-01** | P0 | **로그인 없는 격리 데모 세션 생성**: `/`에서 `예시 프로젝트로 체험` 클릭 시 서버가 방문자 전용 프로젝트·합성 5역할(Frontend, Backend, Testing, Auth, Export)·HttpOnly 쿠키 세션을 생성하고 `/demo`로 이동한다. | **Given** 비로그인 브라우저 두 개 **When** 각각 `예시 프로젝트로 체험` 클릭 **Then** 서로 다른 `projectId`가 발급되고 한쪽의 수정·승인이 다른 쪽에 섞이지 않는다(`AC-DEMO-01`). |
| **REQ-DEMO-02** | P0 | **편집 가능한 제안 초안**: `/demo`에서 활성 기준 규약(`적용 중 v1`)은 읽기 전용 textarea로, 제안 계약(`제안 초안 · 승인 시 버전 생성`)과 변경 이유는 편집 가능한 textarea로 제공한다. | **Given** `/demo` 로드 완료 **When** 제안 계약 JSON 또는 변경 이유를 수정 후 분석 실행 **Then** 고정 fixture가 아니라 수정된 본문이 서버 분석 요청에 전달되어 반영된다(`AC-DEMO-02`). |
| **REQ-DEMO-03** | P0 | **실제 AI 영향 분석 실행**: `변경 영향 분석` 버튼 클릭 시 실행 중 중복 클릭을 막고 진행 문구(`변경과 등록 자료를 분석하는 중`)를 표시하며, 완료 시 구조 diff·소비자별 판정·원문 근거·확인 질문을 같은 화면에 렌더링한다. | **Given** 유효한 제안 초안 **When** `변경 영향 분석` 클릭 **Then** 실제 diff + AI 분석 + 서버 인용 검증 결과가 같은 화면에 표시되고, 실패 시 오류 메시지와 `다시 분석` 버튼을 표시한다(`AC-DEMO-03`). |
| **REQ-DEMO-04** | P0 | **검토 후 승인 및 DB 수신함 생성**: `검토한 대상에게 변경 요청 등록` 클릭 시 기본 수신 계획(직접 영향 3명 + 자료 부족 Export = 4명, 응답 값 기준 동적 렌더링)으로 DB에 후보 버전과 수신함 항목을 생성하고 활성 계약 `v1`을 유지한다. | **Given** 최신 `analyzed` 상태 **When** `검토한 대상에게 변경 요청 등록` 클릭 **Then** 상태가 `승인됨`으로 바뀌고 실제 DB 항목 ID와 `응답 대기`가 표시되며, 새로고침 후에도 유지되고 활성 규약은 `v1` 그대로다(`AC-DEMO-04`). |

### B. 규약 관리 (`REQ-CON`)

| ID | 우선순위 | 요구사항 | 인수 기준 (`Given / When / Then`) |
| :---: | :---: | --- | --- |
| **REQ-CON-01** | P0 | **소형 `ContractDocument` 형식 검증**: `contractKey`, `method`, `path`, `description`, `responseSchema`(object/primitive, `properties`, `required`, `enum`, `additionalProperties`, 최대 깊이 5)만 허용한다. | **Given** `$ref`, 외부 URL 참조, 깊이 6 초과, 또는 잘못된 JSON 입력 **When** 제안 저장/분석 요청 **Then** `400 INVALID_INPUT` 또는 `422 UNSUPPORTED_CONTRACT`를 반환하고 해당 textarea 아래 오류를 표시한다(`AC-CON-01`). |
| **REQ-CON-02** | P0 | **불변 규약 버전 관리**: 승인 전 `proposed_body`는 편집 가능 초안이며, 승인 시에만 불변 `contract_versions` 행을 생성한다. | **Given** `approved`된 변경안 **When** 내용을 바꾸려 시도 **Then** 기존 승인 버전은 수정 불가하며 새 변경 제안으로만 생성할 수 있다(`AC-CON-02`). |
| **REQ-CON-03** | P0 | **규약 구조 Diff 표**: 기준 버전과 제안 버전의 차이를 JSON pointer 경로·이전 값·제안 값·종류(삭제/추가/수정) 표로 표시한다. 삭제+추가만으로 자동 rename을 확정하지 않는다. | **Given** `name` 삭제 및 `fullName` 추가 **When** 구조 비교 실행 **Then** `/responseSchema/properties/name`(삭제), `/responseSchema/properties/fullName`(추가), `/responseSchema/required/1`(수정)이 표시되고 rename은 사용자 이유 기반 제안으로만 표기된다(`AC-CON-03`). |

### C. 하이브리드 영향 분석 엔진 (`REQ-ANA`)

| ID | 우선순위 | 요구사항 | 인수 기준 (`Given / When / Then`) |
| :---: | :---: | --- | --- |
| **REQ-ANA-01** | P0 | **입력 크기 제한 명시**: 작업 최대 12개, 작업당 코드 조각 최대 4개, 조각당 최대 4,000자, 전체 분석 텍스트 최대 30,000자를 강제하며 초과 시 몰래 자르지 않는다. | **Given** 30,000자 초과 입력 **When** 분석 호출 **Then** `413 INPUT_TOO_LARGE`를 반환한다(`AC-ANA-01`). |
| **REQ-ANA-02** | P0 | **결정적 구조 비교 + AI 의미 분석 병합**: 필드 제거·타입 변경은 규칙 코드가 탐지하고, 자연어 의도·단위 변경·코드 조각 관련성은 Gemini 구조화 출력으로 분석하되, 규칙이 확정한 위험을 AI가 근거 없이 낮출 수 없다. | **Given** Fixture A(`name` 제거) 및 Fixture B(`amount` 원→천 원 단위 변경) **When** 분석 실행 **Then** Fixture A는 Frontend/Backend/Testing `affected`, Auth `no_evidence`, Export `unknown` 판정; Fixture B는 의미/표시 영향(`possible` 또는 `affected`)과 근거를 설명한다(`AC-ANA-02`). |
| **REQ-ANA-03** | P0 | **전수 Task 커버리지 & 인용 해시 검증**: AI 출력은 `analyzedTaskIds`의 모든 `taskId`를 누락·중복 없이 정확히 1회 포함해야 하며, 모든 인용 `sourceId`·`quote`·`lineStart..lineEnd`·`sourceHash`가 원문과 일치해야 한다. | **Given** 모델이 없는 `taskId`, 중복 `taskId`, 누락, 또는 원문에 없는 인용문을 반환 **When** 서버 검증 수행 **Then** `502 AI_OUTPUT_INVALID`와 `analysis.state = failed`로 저장하고 승인을 차단한다(`AC-ANA-03`). |
| **REQ-ANA-04** | P0 | **`unknown` vs `no_evidence` 엄격 구분**: 의존성 선언과 코드 조각이 없는 작업은 반드시 `unknown`(자료 부족)으로 분류하고, 관련 없는 계약만 선언된 작업은 `no_evidence`(등록 정보에서 연관 미발견)로 표시한다. | **Given** 의존성 미선언·코드 없음 작업(Export) **When** 분석 완료 **Then** `unknown`으로 표시되고 기본 수신 계획에 확인 대상으로 포함된다(`AC-ANA-04`). |
| **REQ-ANA-05** | P0 | **Stale 분석 탐지**: 분석 이후 제안 본문·이유(`proposal_revision`), 작업/규약(`context_revision`), 또는 활성 기준 버전(`base_version_id`)이 바뀌면 기존 분석을 `stale`(`재분석 필요`)로 표시한다. | **Given** `analyzed` 상태에서 제안 본문 수정 또는 작업 추가 **When** 이전 `analysisId`로 승인 시도 **Then** `409 STALE_ANALYSIS`로 차단된다(`AC-ANA-05`). |
| **REQ-ANA-06** | P0 | **실패 투명성 & 재시도 한도**: AI 호출 실패/타임아웃 시 요청 내 자동 재시도는 최대 1회이며, 최종 실패 시 `503/504`와 `failed` 상태를 반환하고 구조 diff만 완료됐음을 구분해 표시한다. | **Given** AI provider 오류/타임아웃 **When** 분석 실행 **Then** 가짜 성공 응답 대신 오류 카드와 `다시 분석` 버튼이 표시된다(`AC-ANA-06`). |

### D. 승인 · 수신함 · 보고 · 확인 · 활성화 (`REQ-APP`, `REQ-INB`, `REQ-ACT`)

| ID | 우선순위 | 요구사항 | 인수 기준 (`Given / When / Then`) |
| :---: | :---: | --- | --- |
| **REQ-APP-01** | P0 | **수신 계획 정합성 검증**: 승인 시 `affected`/`possible`/`unknown` 작업은 각각 수신 계획에 정확히 1회 포함되거나 사유가 있는 `excludedFindings`에 1회 들어가야 한다. 소유자 불일치·중복·무사유 누락은 거절한다. | **Given** `unknown` 작업을 사유 없이 제외하거나 타 `agentId`로 배정 **When** `POST /changes/:id/approve` 호출 **Then** `400/409`로 전체 거절되고 후보·수신자가 전혀 생성되지 않는다(`AC-APP-01`). |
| **REQ-APP-02** | P0 | **승인 원자성 & 멱등성 & 단일 승인 제약**: 동일 규약에 `approved` 변경은 최대 1개이며, 후보 버전 생성·수신자 생성·상태 전환·감사 이벤트는 단일 DB 트랜잭션으로 처리한다. | **Given** 동일 `Idempotency-Key`로 승인 2회 요청 또는 동시 2개 제안 승인 **When** 서버 처리 **Then** 동일 키는 기존 결과를 반환(중복 생성 0건), 다른 본문 동일 키는 `409 IDEMPOTENCY_MISMATCH`, 동시 2개 제안은 1개만 승인된다(`AC-APP-02`). |
| **REQ-INB-01** | P0 | **순수 조회 수신함**: 에이전트는 자기 수신함 항목만 조회(`GET /inbox`, `get_inbox`)하며 조회만으로 상태·revision·감사 이벤트가 바뀌지 않는다. | **Given** `pending` 항목이 있는 에이전트 **When** `get_inbox` 호출 **Then** 항목은 반환되나 상태는 계속 `pending`이고 새 `audit_events`가 생기지 않는다(`AC-INB-01`). |
| **REQ-INB-02** | P0-Reduced* | **명시적 상태 응답 (`respond_to_change`)**: 부모 변경이 `approved`인 동안 해당 에이전트만 `acknowledge | start | block | resume` 전이를 수행한다. | **Given** 에이전트 B가 자신의 `pending` 항목에 `acknowledge` 호출 **When** 정상 처리 **Then** `acknowledged`로 전이되고 `audit_events`에 기록된다. B가 A의 항목에 호출하면 `403/404`로 거절된다(`AC-INB-02`). |
| **REQ-INB-03** | P0-Reduced* | **반영 보고 (`report_completion`)**: 에이전트가 대상 후보 버전 ID, `resolution`(`adapted`/`not_applicable`), 요약, 변경 경로, 테스트 명령·발췌를 제출하면 `reported`로 전이하고 서버가 `report_hash`를 계산한다. | **Given** `in_progress` 또는 `acknowledged` 항목 **When** 보고 제출 **Then** `reported`와 `report_hash`가 저장되며, 기존 `confirmed`가 있었다면 보고 수정 시 해제된다(`AC-INB-03`). |
| **REQ-INB-04** | P0-Reduced* | **담당자 확인(`confirm`) & 수정 요청(`request-changes`)**: `owner`만 최신 `revision`과 `reportHash` 일치 조건으로 `confirmed` 확정하거나, 사유(`review_note`)를 남겨 `in_progress`로 되돌릴 수 있다. | **Given** `reported` 항목 **When** `owner`가 최신 `reportHash`로 확인 **Then** `confirmed`로 전이된다. `reportHash` 불일치 또는 `agent` 토큰 호출은 `409/403` 거절된다(`AC-INB-04`). |
| **REQ-ACT-01** | P0-Reduced* | **조건부 규약 활성화 (`activate`)**: `owner`가 호출 시 ① `approved` 상태 ② 필수 수신자 전원 `confirmed` + 최신 `report_hash` 일치 ③ 미해결 `blocked` 없음 ④ `base_version_id == active_version_id` ⑤ `approved_context_revision == projects.context_revision`을 모두 만족해야 `contracts.active_version_id`를 전환한다. | **Given** 보고만 있고 미확인인 수신자가 1명이라도 존재 **When** 활성화 시도 **Then** `409 RECIPIENTS_NOT_CONFIRMED`와 구체적 차단 사유를 반환하고 활성 규약은 유지된다(`AC-ACT-01`). |

> `* P0-Reduced`: 3시간 미만 축소 모드(`development.md` §21) 채택 시 `REQ-INB-02~04`, `REQ-ACT-01` 중 미완 항목은 “이번 제출 범위 제외”로 명시하고 숨기지 않는다.

### E. MCP · 인증 · UI · 평가 요구사항 (`REQ-MCP`, `REQ-AUTH`, `REQ-UX`, `REQ-EVAL`)

| ID | 우선순위 | 요구사항 | 인수 기준 (`Given / When / Then`) |
| :---: | :---: | --- | --- |
| **REQ-MCP-01** | P0 | **Stateless 원격 MCP 엔드포인트**: `/api/mcp`에 공식 `mcp-handler` 기반으로 10개 에이전트 도구를 노출하고 `src/server/services`를 직접 호출한다. | **Given** 유효한 에이전트 Bearer 토큰 **When** MCP `tools/list` 및 `get_context`/`get_inbox` 호출 **Then** 사람 전용 도구(`approve/confirm/activate`)는 노출되지 않으며 프로젝트 스냅샷이 반환된다(`AC-MCP-01`). |
| **REQ-MCP-02** | P0 | **두 독립 클라이언트 교차 연결 검증**: 서로 다른 두 클라이언트 A·B가 같은 프로젝트에서 A 제안 → owner 승인 → B `get_inbox` 조회 및 `acknowledge` → 웹 상태 반영을 검증한다. | **Given** 클라이언트 A·B 토큰 **When** A 제안 후 owner 승인, B가 `get_inbox`·`respond_to_change` 실행 **Then** 웹 화면에 B의 `수신 확인`이 표시되고 B가 A 항목 응답 시 거절된다(`AC-MCP-02`). |
| **REQ-AUTH-01** | P0 | **토큰 보안 & 프로젝트 격리**: 32바이트 이상 난수 토큰의 서버 비밀키 해시만 DB에 저장하고, 프로젝트 A 토큰으로 프로젝트 B 리소스 접근 시 존재를 노출하지 않도록 일관된 `404`를 반환한다. | **Given** 프로젝트 A 토큰과 프로젝트 B의 `changeId` **When** 조회/수정 요청 **Then** `404 NOT_FOUND`를 반환하고 로그에 토큰·쿠키가 남지 않는다(`AC-AUTH-01`). |
| **REQ-UX-01** | P0 | **네이티브 접근성 & 모바일 390px 완주**: 핵심 경로는 native `button`/`a`/`input`/`textarea`(높이 ≥44px, 라벨+placeholder, `aria-live`)로 구성하며 `select`/`contenteditable`/canvas/드래그/hover-only를 금지한다. | **Given** 390px 모바일 뷰포트 및 키보드 탭 탐색 **When** `/demo` 3단계 수행 **Then** 가로 오버플로 없이 3단계 완료 및 콘솔 오류 0건(`AC-UX-01`). |
| **REQ-UX-02** | P0 | **증분 이벤트 조회(`event_seq`)**: 감사 이벤트는 프로젝트별 단조 증가 `event_seq` 순으로 정렬하며 `afterCursor`로 누락 없이 조회한다. 가짜 에이전트 대사·타이핑 애니메이션을 금지한다. | **Given** 승인·응답·보고 이벤트 발생 **When** `GET /events?afterCursor=N` 호출 **Then** `event_seq > N` 오름차순으로 반환되고 `nextCursor`·`hasMore`가 정확하다(`AC-UX-02`). |
| **REQ-EVAL-01** | P0 | **현장 외부 사용자 3인 검증**: 팀 외 참가자 3명 대상 수동 vs 일반 AI vs CommonGround 비교 관찰을 기록하고, 미측정 항목은 `미측정`으로 표기한다. | **Given** 표준 기록 양식과 3세트 사례(A/B/C) **When** 3인 관찰 완료 **Then** 시간·누락 수·오탐 수·검수 시간이 문서화된다(`AC-EVAL-01`). |

---

## 3. 비기능 요구사항 (`NFR-*`)

| ID | 항목 | 목표 기준 (초기 목표값, `development.md` §19) |
| :---: | --- | --- |
| **NFR-01** | 일반 조회 응답 시간 | 보통 1초 이내 (`Cache-Control: no-store`) |
| **NFR-02** | 체험 영향 분석 응답 시간 | 30초 이내 목표, 서버 함수 타임아웃보다 짧은 `AI_REQUEST_TIMEOUT_MS` 설정 |
| **NFR-03** | 웹 상태 갱신 | 화면 가시 상태에서만 3초 간격 REST polling (완료 화면에 불필요한 spinner 금지) |
| **NFR-04** | 규모 한도 | 체험 에이전트 5개(실제 파일럿 최대 10개), 분석당 작업 최대 12개, 데모 TTL 24시간 |
| **NFR-05** | 보안 로그 정책 | `requestId/projectId/actorId/operation/error_code`만 기록; API 키·토큰·쿠키·전체 원문 금지 |

---

## 4. 표준 테스트 Fixture 명세 (`development.md` §16, `design.md` §19)

### Fixture A: `user.read` 필드 이름 변경 (`name` → `fullName`) — 기본 심사 경로
- **변경 의도**: `user.read 응답의 name을 fullName으로 바꾸고 기존 name은 제거한다`
- **구조 Diff**: `/responseSchema/properties/name` 삭제, `/responseSchema/properties/fullName` 추가, `/responseSchema/required/1` (`name` → `fullName`) 수정
- **합성 5역할 및 기대 판정**:

| 역할 | 작업 | 등록 근거 (합성 예시) | 기대 `verdict` | 기본 수신 계획 |
| --- | --- | --- | :---: | :---: |
| **Frontend** | 프로필 표시 | `const label = user.name;` + `user.read` consumer | `affected` | 포함 (필수) |
| **Backend** | 사용자 응답 생성 | `return { id: user.id, name: user.name };` + producer | `affected` | 포함 (필수) |
| **Testing** | 응답 검사 | `expect(body.name).toBeDefined();` + consumer | `affected` | 포함 (필수) |
| **Auth** | 세션 확인 | `auth.session` + `session.userId`만 등록 | `no_evidence` *(등록 범위 한정)* | 자동 제외 |
| **Export** | CSV 내보내기 | 의존성 미선언, 코드 조각 없음 | `unknown` *(자료 부족)* | **포함 (확인 필요)** |

### Fixture B: `amount` 의미·단위 변경 (원 → 천 원) — AI 의미 분석 검증
- **구조**: `/responseSchema/properties/amount` (`number`) 유지 — 구조 diff만으로는 감지 불가.
- **의미 변경**: 기준 `description` = `"amount는 원 단위"` → 후보 `description` = `"amount는 천 원 단위"` + 변경 이유 명시.
- **소비 근거**: 작업 설명 `"금액에 원을 붙여 화면에 표시"` + 코드 `const display = body.amount + "원";`.
- **기대 결과**: AI가 표시·계산 단위 불일치 위험을 원문 인용과 함께 `possible` 또는 `affected`로 분류하고, 자료 없는 작업은 `unknown` 유지.

### 확장 프리셋 옵션 (`GOV-02`, PM 의견 반영 선택 슬롯)
- 핵심 P0(Fixture A·B) 통과 후, 사용자 확장성(`B`) 시연을 위해 **1~2인 빌더 요금제·권한 정책 변경** 프리셋을 보조 탭/예시로 제공 가능(단, 기본 `/demo` 첫 화면은 Fixture A 3단계 경로 고정).

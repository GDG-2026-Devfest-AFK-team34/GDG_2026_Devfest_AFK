---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - CommonGround
  - SDD
  - Architecture
---

# 03. Architecture, Data Model, State Machines & AI Pipeline Spec

> 상위 인덱스: [[00_SDD_INDEX]] · 헌법: [[01_CONSTITUTION]] · 요구사항: [[02_REQUIREMENTS_SPEC]]  
> 근거: `CommonGround_Dev_Pack/docs/development.md` §5–9, §12–13, §18

## 1. 시스템 아키텍처 (`ARC-01`)

웹 대시보드(REST)와 외부 코딩 에이전트(MCP)는 **단일 Next.js App Router 애플리케이션** 내의 동일한 인증·서비스 계층(`src/server/services`)을 직접 호출한다(`INV-01`).

```mermaid
flowchart TD
    W["Web Dashboard (Next.js App Router)"] --> R["REST Adapter (/api/v1/*)"]
    E["Coding Agents (Antigravity / Claude / etc.)"] --> M["MCP Adapter (/api/mcp)"]
    R --> AUTH["AuthContext Resolver (Cookie / Bearer Token Hash)"]
    M --> AUTH
    AUTH --> SVC["Domain Services (src/server/services)"]
    SVC --> REPO["Project-Scoped Repositories (src/server/repositories)"]
    REPO --> DB["Supabase PostgreSQL (11 Tables + Tx / Locks)"]
    SVC --> PIPE["Hybrid Impact Pipeline (src/server/analysis)"]
    PIPE --> DIFF["1. Deterministic Contract Diff"]
    PIPE --> AI["2. Gemini Structured Output (Outside DB Tx)"]
    PIPE --> VER["3. Task Coverage & Citation Hash Verifier"]
    VER --> REPO
```

### 확정 기술 스택 (`development.md` §5.2)

| 영역 | 기술 | SDD 적용 원칙 |
| --- | --- | --- |
| 웹 · REST | Next.js App Router + TypeScript | 단일 레포 · Vercel Node runtime 배포 |
| UI 스타일 | Tailwind CSS + Native HTML Controls | `button`/`input`/`textarea`/`a` 우선, 그래프는 보조 |
| 영속 DB | Supabase PostgreSQL (관리 키는 서버 전용) | RLS 활성화 + 서비스/RPC에서 `projectId` 강제 |
| 스키마 검증 | Zod | REST · MCP · AI 출력의 단일 검증 소스 |
| AI 모델 | Google GenAI SDK (`GEMINI_MODEL` 환경변수) | Structured Output + 서버측 사후 검증 필수 |
| 원격 MCP | `mcp-handler` 2.x (stateless) | 구형/신형 SDK 혼용 금지, lockfile 버전 고정 |
| 검증 도구 | Vitest (규칙/통합) + Playwright (E2E) | 실제 실행 명령과 결과를 근거로 제출 |

---

## 2. 공용 도메인 타입 계약 (`src/domain/`, `ARC-02`)

모든 계층(REST, MCP, Analysis, UI)은 `src/domain/`의 단일 타입 정의를 import하며 문자열 union을 중복 선언하지 않는다.

```typescript
export type ChangeStatus =
  | "draft"
  | "analyzed"
  | "approved"
  | "activated"
  | "rejected"
  | "cancelled";

export type AnalysisState =
  | "idle"
  | "running"
  | "succeeded"
  | "failed"
  | "stale";

export type RecipientStatus =
  | "pending"
  | "acknowledged"
  | "in_progress"
  | "blocked"
  | "reported"
  | "confirmed";

export type ImpactVerdict =
  | "affected"
  | "possible"
  | "no_evidence"
  | "unknown";

export type ReportResolution = "adapted" | "not_applicable";

export interface AuthContext {
  projectId: string;
  actorId: string;
  actorKind: "owner" | "agent";
  role: "owner" | "agent";
  agentId: string | null;
  demo: boolean;
}

export interface ContractDocument {
  contractKey: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  description: string;
  responseSchema: Record<string, unknown>; // object/primitive, max depth 5, no $ref
}

export interface SourceSnippet {
  id: string;
  path: string;
  text: string;      // LF normalized, whitespace preserved
  sha256: string;    // server-computed UTF-8 hash
  capturedAt: string; // UTC ISO 8601
}

export interface ContractReference {
  contractId: string;
  role: "producer" | "consumer";
  selectors: string[];
}

export interface TaskSnapshot {
  id: string;
  ownerAgentId: string;
  title: string;
  description: string;
  revision: number;
  referencesDeclared: boolean;
  contractRefs: ContractReference[];
  snippets: SourceSnippet[];
}

export interface EvidenceCitation {
  sourceId: string;
  sourceHash: string;
  lineStart: number; // 1-based inclusive
  lineEnd: number;   // 1-based inclusive
  quote: string;     // exact substring of snippet text
}

export interface ImpactFinding {
  taskId: string;
  verdict: ImpactVerdict;
  severity: "high" | "medium" | "low"; // priority, NOT model confidence %
  reason: string;
  evidence: EvidenceCitation[];
  suggestedActions: string[];
  questions: string[];
  derivedBy: "rule" | "ai" | "hybrid"; // server-computed
}
```

### ID · Revision · Hash 불변 규칙 (`development.md` §6.3)

| 개념 | 역할 | 증가 시점 | 혼용 금지 대상 |
| --- | --- | --- | --- |
| `*.revision` | 행 단위 낙관적 잠금 (`tasks`, `contracts`, `changes`, `change_recipients`) | 해당 행의 내용 또는 상태 변경 시 +1 | `proposal_revision` |
| `changes.proposal_revision` | 분석 입력 버전 | `proposed_body` 또는 `reason` 편집 시에만 +1 | `changes.revision` |
| `projects.context_revision` | 분석 대상 프로젝트 컨텍스트 버전 | 작업 생성·수정·삭제, 활성 규약 전환, 결정 변경 시 +1 (조회·응답·보고·확인은 불변) | `last_event_seq` |
| `projects.last_event_seq` | 감사 이벤트 단조 증가 순번 (`bigint`, API cursor는 십진 문자열) | 실제 상태 변경 이벤트 기록 시 프로젝트 잠금 하에 +1 | UUID / 타임스탬프 |
| Canonical JSON Hash | `body_hash`, `input_hash`, `request_hash`, `report_hash` | 키 정렬 단일 canonical serializer + UTF-8 SHA-256 (서버 계산) | 클라이언트 제출 해시 |

---

## 3. 데이터 모델 (11개 테이블, `ARC-03`)

### 도메인 테이블 (8개) + 운영 테이블 (3개)

| 구분 | 테이블 | 핵심 컬럼 | 핵심 불변/제약 |
| :---: | --- | --- | --- |
| 도메인 | `projects` | `id`, `name`, `context_revision`, `last_event_seq`, `demo`, `expires_at` | 모든 프로젝트 mutation의 최상위 잠금 기준 |
| 도메인 | `agents` | `id`, `project_id`, `display_name`, `program`, `last_seen_at` | `last_seen_at`은 명시적 활동 기준(온라인 추정 금지) |
| 도메인 | `tasks` | `id`, `project_id`, `owner_agent_id`, `revision`, `title`, `description`, `references_declared`, `contract_refs` (JSONB), `snippets` (JSONB) | 인덱스 `(project_id, owner_agent_id)` |
| 도메인 | `contracts` | `id`, `project_id`, `key`, `active_version_id`, `revision` | Unique `(project_id, key)` |
| 도메인 | `contract_versions` | `id`, `project_id`, `contract_id`, `version_no`, `parent_version_id`, `body`, `body_hash` | Unique `(contract_id, version_no)`, **생성 후 불변** |
| 도메인 | `changes` | `id`, `project_id`, `contract_id`, `proposer_agent_id`, `base_version_id`, `proposed_body`, `revision`, `proposal_revision`, `reason`, `status`, `approved_version_id`, `approved_analysis_id`, `approved_context_revision` | **Partial Unique**: 규약당 `status='approved'` 최대 1개 |
| 도메인 | `analyses` | `id`, `project_id`, `change_id`, `state`, `snapshot`, `input_hash`, `result`, `model`, `error_code`, `started_at`, `finished_at` | 성공 스냅샷 불변; 90초 초과 미완료 실행은 조회 시 stale 표기 |
| 도메인 | `change_recipients` | `id`, `project_id`, `change_id`, `agent_id`, `required`, `status`, `revision`, `task_ids`, `request_snapshot`, `report`, `report_hash`, `confirmed_report_hash`, `review_note` | Unique `(change_id, agent_id)`; 인덱스 `(project_id, agent_id, status)` |
| 운영 | `credentials` | `id`, `project_id`, `actor_id`, `agent_id`, `role`, `token_hash`, `expires_at`, `revoked_at` | 원본 토큰 미저장(서버 비밀키 해시만 저장) |
| 운영 | `mutation_keys` | `project_id`, `actor_id`, `operation`, `key`, `request_hash`, `result_ref`, `state`, `created_at` | Unique `(project_id, actor_id, operation, key)` |
| 운영 | `audit_events` | `id`, `project_id`, `event_seq`, `actor_id`, `entity_type`, `entity_id`, `event_type`, `payload`, `created_at` | Unique `(project_id, event_seq)`; 이력 삭제 금지 |

### 필수 SQL 제약 핵심 (`development.md` §7.2)

```sql
create unique index one_approved_change_per_contract
  on changes (project_id, contract_id) where status = 'approved';

create unique index one_recipient_per_agent
  on change_recipients (change_id, agent_id);

create unique index idempotency_scope
  on mutation_keys (project_id, actor_id, operation, key);

create unique index ordered_project_events
  on audit_events (project_id, event_seq);
```

---

## 4. 상태 머신 명세 (`SM-01`, `SM-02`)

### 4.1 변경 제안 상태 (`ChangeStatus`)

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> analyzed: 분석 성공 (revision 일치)
    analyzed --> draft: 제안 수정 (proposal_revision++, 기존 분석 stale)
    analyzed --> approved: owner 승인 (후보 버전 + 수신함 생성, active 불변)
    analyzed --> rejected: owner 거절
    draft --> cancelled: 취소
    analyzed --> cancelled: 취소
    approved --> cancelled: 취소 (수신함 읽기 전용 종료)
    approved --> activated: 필수 보고 confirmed + 조건 충족 시 활성화
    rejected --> [*]
    cancelled --> [*]
    activated --> [*]
```

- **파생 UI 상태** *(DB enum 추가 금지)*: `반영 중`(approved + 필수 미완료), `차단됨`(필수 중 blocked 존재), `활성화 가능`(모든 조건 충족), `분석 오래됨`(revision/hash 불일치).
- **`적용 중` 배지 조건**: 오직 `approved_version_id == contracts.active_version_id`일 때만 표시.

### 4.2 수신자 상태 (`RecipientStatus`)

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> acknowledged: 명시적 acknowledge
    acknowledged --> in_progress: 작업 시작 (start)
    acknowledged --> blocked: 확인 질문 (block)
    in_progress --> blocked: 진행 차단 (block)
    blocked --> in_progress: 차단 해소 (resume)
    in_progress --> reported: 반영 보고 (report_hash 계산)
    acknowledged --> reported: 영향 없음 근거 보고 (not_applicable)
    reported --> confirmed: owner가 report_hash 일치 확인
    confirmed --> reported: 보고 수정 (기존 확인 해제)
    reported --> in_progress: owner 수정 요청 (review_note 보존)
```

- 모든 수신자 mutation은 **부모 변경이 `approved`일 때만** 허용한다 (`activated/rejected/cancelled`는 읽기 전용).

---

## 5. 동시성 · 트랜잭션 · 멱등성 명세 (`TX-01` ~ `TX-03`)

1. **고정 잠금 순서 (`TX-01`)**:
   `projects` → `mutation_keys` → `contracts` → `changes` → `change_recipients` / `tasks` (동일 테이블 복수 행은 ID 오름차순). 역순 잠금 절대 금지. `projects` 잠금은 `last_event_seq` 할당 및 commit까지 유지하되, **AI 모델 호출 중에는 절대 잠금을 유지하지 않는다.**
2. **`approve_change` 원자 트랜잭션 (`TX-02`)**:
   ① `owner` 권한·프로젝트 확인 → ② `projects` 잠금 & `mutation_keys` 검사 → ③ `contracts` → `changes` 잠금 → ④ `expectedRevision == changes.revision` 및 `analysis`의 `proposal_revision`·`base_version_id`·`context_revision` 일치 검사 → ⑤ 동일 규약 기존 `approved` 부재 확인 → ⑥ `recipientPlan`/`excludedFindings` 전수·소유자 검증 → ⑦ 불변 `contract_versions` + `change_recipients(revision=1)` 생성 (`active_version_id` 불변) → ⑧ `changes.status = approved`, `approved_context_revision` 고정, `audit_events` 기록 → ⑨ `mutation_keys` 결과 저장 후 commit.
3. **`activate_change` 원자 트랜잭션 (`TX-03`)**:
   ① `owner` 확인 → ② 고정 순서 잠금 → ③ `approved` & `expectedRevision` 확인 → ④ 필수 수신자 전원 `confirmed` & `confirmed_report_hash == report_hash` & 대상 버전 `== approved_version_id` 확인 → ⑤ 미해결 `blocked` 없음 확인 → ⑥ `active_version_id == base_version_id` & `approved_context_revision == projects.context_revision` 확인 → ⑦ `contracts.active_version_id` 전환, `contracts.revision++`, `changes.status = activated`, `projects.context_revision++`, `audit_events` 기록 → commit.
4. **멱등성 정책**: 동일 키 + 동일 `request_hash` 완료 요청 → 기존 결과 재반환(새 이벤트 미생성); 동일 키 + 다른 `request_hash` → `409 IDEMPOTENCY_MISMATCH`; 진행 중 → `409 REQUEST_IN_PROGRESS`.

---

## 6. 하이브리드 영향 분석 파이프라인 (11단계, `ARC-04`)

1. 권한(`AuthContext`), 입력 크기(`<= 30,000자`, 작업 `<= 12`, 조각 `<= 4 × 4,000자`), `ContractDocument` 형식 검증(초과 시 `413`, `$ref` 시 `422`).
2. 변경 전후 canonical JSON과 `AnalysisSnapshot`(`proposalRevision`, `projectContextRevision`, `baseVersionId`, `proposedBodyHash`, `taskRevisions`, `analyzedTaskIds`, `repositoryScanned: false`) 생성, 짧은 트랜잭션으로 `analyses(state='running')` 저장.
3. 결정적 구조 비교기 실행: 제거된 필드, 타입 변경, `required` 변경, `description` 변경 추출 (삭제+추가 자동 rename 확정 금지).
4. 선언된 `producer`/`consumer` 관계 및 `selectors`로 1차 규칙 후보 표시.
5. **DB 트랜잭션 밖**에서 Gemini Structured Output 호출 (`AI_REQUEST_TIMEOUT_MS` 제한, 요청 내 최대 1회 재시도).
6. Zod/JSON Schema 구조 검증.
7. **전수 Task 집합 검증**: 출력 `taskId` 집합 == `snapshot.analyzedTaskIds` (누락·중복·미등록 ID 시 실패).
8. **근거 원문 검증**: 모든 `evidence`의 `sourceId` 존재 여부, 해당 task 소속 여부, `lineStart..lineEnd`(1-based inclusive)와 `quote` 원문 일치 확인 후 서버가 `sourceHash` 재계산.
9. **자료 부족 불변 규칙**: 의존성 미선언 + 코드 조각 없음 작업은 `unknown` 유지(`no_evidence` 하향 금지).
10. **규칙 우선 병합**: 규칙이 확정한 직접 영향(`affected`)을 AI가 근거 없이 하향하지 못하게 병합하고 `derivedBy`(`rule`/`ai`/`hybrid`) 및 `coverage`를 서버가 재계산.
11. 최종 트랜잭션에서 입력 revision 재확인 후 결과 저장(도중 입력이 바뀌었으면 과거 기록으로만 보존하고 최신 제안은 `stale` 유지). 실패 시 `state='failed'`, `error_code` 저장.

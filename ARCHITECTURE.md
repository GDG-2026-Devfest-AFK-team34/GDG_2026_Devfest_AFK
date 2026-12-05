# ARCHITECTURE.md — CommonGround System Architecture

> **기준일**: 2026-12-05 (KST) · **최종 기준 원천**: `docs/sdd/ (source: CommonGround_Dev_Pack/) docs/development.md` (v1.0)  
> **상세 SDD 참조**: `docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md`, `04_API_MCP_AND_UI_SPEC.md`

---

## 1. 핵심 아키텍처 원칙 (Single App · Shared Services · Serverless-Safe)

1. **단일 서비스 계층 (`INV-01`)**: 웹 REST(`/api/v1/*`)와 원격 MCP(`/api/mcp`)는 `src/server/services/`의 동일한 인증된 서비스 함수를 직접 호출한다. MCP 핸들러가 자기 앱의 REST URL을 HTTP 재호출하지 않는다.
2. **서버리스 영속성 (`INV-02`)**: 프로젝트·규약·분석·수신함 상태는 모듈 전역 변수에 두지 않고 **Supabase PostgreSQL**에 영속 저장한다. *(인프라 미연결 축소 데모 시 동일 `Repository` 인터페이스를 유지하되 DB 영속 여부를 명확히 구분 표시한다.)*
3. **권한 경계 (`INV-09`)**: `projectId`, `actorId`, `agentId`, `role`은 오직 서버가 검증한 `AuthContext`(HttpOnly 세션 쿠키 또는 Bearer 토큰 해시)에서만 확정한다. 브라우저는 Supabase에 직접 쓰지 않고 같은 출처 REST API만 호출한다.
4. **트랜잭션 & 잠금 순서 (`INV-10`)**:
   - 외부 AI 모델 호출은 **DB 트랜잭션 밖**에서 실행한다.
   - 이벤트를 기록하는 모든 mutation은 **`projects → mutation_keys → contracts → changes → change_recipients/tasks`** 고정 잠금 순서를 따른다(동일 테이블 복수 행은 ID 오름차순).
   - `projects` 잠금은 `last_event_seq` 할당 및 commit까지 유지한다.

```mermaid
flowchart TD
    W["Web Dashboard (Next.js App Router)"] --> R["REST Adapter (/api/v1/*)"]
    E["Coding Agents (Antigravity / Claude / etc.)"] --> M["MCP Adapter (/api/mcp)"]
    R --> AUTH["AuthContext Resolver (Cookie / Bearer Token Hash)"]
    M --> AUTH
    AUTH --> SVC["Shared Domain Services (src/server/services)"]
    SVC --> REPO["Project-Scoped Repositories (src/server/repositories)"]
    REPO --> DB["Supabase PostgreSQL (11 Tables + Tx / RLS)"]
    SVC --> PIPE["Hybrid Impact Pipeline (src/server/analysis)"]
    PIPE --> DIFF["1. Deterministic Contract Diff"]
    PIPE --> AI["2. Gemini Structured Output (Outside DB Tx)"]
    PIPE --> VER["3. Task Coverage & Citation Hash Verifier"]
    VER --> REPO
```

---

## 2. 기술 스택 및 표준 디렉터리 소유권

### 기술 스택 (`development.md` §5.2)
- **Web / REST**: Next.js App Router + TypeScript + Tailwind CSS (Vercel Node runtime)
- **Database**: Supabase PostgreSQL (관리 키는 서버 전용, RLS 활성화 + 서비스 레벨 `projectId` 필터 강제)
- **Validation**: Zod (REST · MCP · AI 출력 단일 검증 스키마)
- **AI**: Google GenAI SDK (`GEMINI_API_KEY`, `GEMINI_MODEL` 서버 환경변수)
- **MCP**: `mcp-handler` 2.x (stateless 원격 MCP, 구형/신형 SDK 혼용 금지)
- **Test**: Vitest (규칙·통합) + Playwright (브라우저 E2E)

### 디렉터리 구조 및 역할 소유권 (`development.md` §18.1, §20)

| 경로 | 책임 | 5인 역할 | 원격 4-Pane (`pj-x99-pr9`) |
| --- | --- | --- | --- |
| `src/domain/` | 공용 타입, enum, Zod 스키마, 상태 규칙 | Lead | `engine` (Lead 통합) |
| `src/server/services/` | 제안·분석·승인·수신함·활성화 비즈니스 로직 | Lead | `engine` |
| `src/server/repositories/` | 프로젝트 범위 DB 접근 계층 | Lead | `engine` |
| `supabase/migrations/` | 11테이블·제약·인덱스·RPC·RLS | Lead | `engine` |
| `src/server/auth/` | 세션·에이전트 토큰 해시·`AuthContext` | MCP | `engine` |
| `src/server/mcp/`, `src/app/api/mcp/` | `mcp-handler` 10개 도구 어댑터 | MCP | `engine` |
| `src/server/analysis/` | 구조 diff · Gemini 호출 · 인용/해시 검증 | AI | `engine` |
| `src/app/api/v1/` | REST 라우트 핸들러 (Zod→Auth→Service→DTO) | Lead | `engine` |
| `src/features/`, `src/components/`, `src/app/` | 페이지 · UI 컴포넌트 · 스타일 | Frontend | `ui` |
| `fixtures/`, `tests/`, `docs/` | 합성 fixture · 단위/통합/E2E 테스트 · 평가 기록 | QA/Eval | `qa` |

---

## 3. 공용 도메인 계약 및 데이터 모델

### 핵심 Enum (단일 정의, 화면 중복 선언 금지)
- `ChangeStatus`: `"draft" | "analyzed" | "approved" | "activated" | "rejected" | "cancelled"` (`adapting`, `ready`는 파생 UI 상태)
- `AnalysisState`: `"idle" | "running" | "succeeded" | "failed" | "stale"`
- `RecipientStatus`: `"pending" | "acknowledged" | "in_progress" | "blocked" | "reported" | "confirmed"`
- `ImpactVerdict`: `"affected" | "possible" | "no_evidence" | "unknown"`
- `ReportResolution`: `"adapted" | "not_applicable"`

### DB 11개 테이블 (도메인 8 + 운영 3)
- **도메인**: `projects` (`context_revision`, `last_event_seq`), `agents`, `tasks` (`contract_refs`, `snippets` JSONB), `contracts` (`active_version_id`), `contract_versions` (불변), `changes` (`revision`, `proposal_revision`, `approved_context_revision`), `analyses` (스냅샷·결과·오류), `change_recipients` (`status`, `revision`, `report_hash`, `confirmed_report_hash`, `review_note`)
- **운영**: `credentials` (`token_hash`만 저장), `mutation_keys` (멱등성), `audit_events` (`event_seq` 단조 증가)
- **필수 Unique 제약**:
  1. `changes(project_id, contract_id) WHERE status = 'approved'` (규약당 승인 진행 중 변경 최대 1개)
  2. `change_recipients(change_id, agent_id)` (변경당 에이전트 1개 수신함)
  3. `mutation_keys(project_id, actor_id, operation, key)` (멱등성 범위)
  4. `audit_events(project_id, event_seq)` (프로젝트별 이벤트 순번)

### Revision · Sequence 구분 규칙
- `*.revision`: 행 단위 낙관적 잠금 (`expectedRevision` 대조).
- `changes.proposal_revision`: 제안 본문·이유 편집 시에만 증가 (분석 stale 판단 기준).
- `projects.context_revision`: 작업·활성 규약·결정 변경 시 증가 (조회·응답·보고·확인은 불변).
- `projects.last_event_seq`: 감사 이벤트 순번 (`GET /events`, MCP `get_updates` cursor 기준; polling/조회로 증가 안 함).

---

## 4. 상태 전이 · 트랜잭션 · 하이브리드 AI 파이프라인

### 핵심 불변 분리
- **승인 (`approve_change` 단일 Tx)**: 최신 분석·revision·수신 계획 검증 → 불변 후보 버전 + `change_recipients(pending)` 원자 생성. **`contracts.active_version_id`는 유지한다.**
- **수신·보고·확인 (`approved` 동안만 허용)**: `get_inbox`는 순수 조회(`pending` 유지) → 명시적 `acknowledge` → `in_progress`/`blocked` → `reported`(`report_hash` 생성) → owner의 `confirmed`(`reportHash` 일치 필수, 보고 수정 시 무효화) 또는 `request-changes`(`review_note` 보존, `in_progress` 복귀).
- **활성화 (`activate_change` 단일 Tx)**: owner 전용. 필수 수신자 전원 최신 `report_hash` `confirmed` + `blocked` 없음 + `base_version_id == active_version_id` + `approved_context_revision == projects.context_revision` 충족 시에만 `active_version_id` 전환. (Git 병합·배포 아님.)

### 하이브리드 영향 분석 파이프라인
1. 입력 검증(`ContractDocument` 최대 깊이 5, `$ref` 거절 `422`, 전체 텍스트 `<= 30,000자` 초과 시 `413`).
2. `AnalysisSnapshot` 생성 (`analyses.state = running`).
3. 결정적 구조 diff(제거/타입/required/description) + `producer`/`consumer` 참조 매칭.
4. DB 트랜잭션 밖에서 Gemini Structured Output 호출(타임아웃 예산 준수, 최대 1회 재시도).
5. **서버 사후 검증**: ① `analyzedTaskIds` 전수 1회 포함 ② 모든 `evidence`의 `sourceId`·`quote`·`lineStart..lineEnd` 원문 일치 및 `sourceHash` 재계산 ③ 자료 없음=`unknown` 유지 ④ 규칙 확정 위험 하향 금지.
6. 검증 실패·호출 실패 시 `state = failed` 저장 (고정 성공 응답으로 위장 금지).

---

## 5. 원격 멀티 에이전트 실행 아키텍처 (`pj-x99-pr9`)

- **호스트**: `pj-x99-pr9.tail0bfda4.ts.net` (28코어 / 31GB RAM), 작업 경로 `/home/pj/dev/GDG_2026_Devfest_AFK`
- **4-Pane / 3-Worktree**: 좌측 `Orchestrator`(`main`) | 우측 3단 `engine`(`agent/engine`), `ui`(`agent/ui`), `qa`(`agent/qa`)
- **컨텍스트 절감**: `.claudeignore` + 슬림 `CLAUDE.md` + 역할별 `<40`줄 프롬프트 + `--no-session-persistence` + 공유 런타임 `.workflow-runtime/{queue,handoffs,status,logs,artifacts}`
- **동적 모델/Effort 라우팅**: `.workflow/scripts/select-model.py` (`easy`→`haiku/low`, `medium`→`sonnet/medium`, `hard`→`opus/high`, `critical`→`opus/xhigh`, 재시도 시 단계적 에스컬레이션)
- **통합 게이트**: 브랜치 자동 병합 → `npm run typecheck` → `npm run build` → Playwright E2E(`tests/e2e-smoke.mjs`) 통과 시 `origin/main` 자동 `git push`(GitHub↔Vercel 배포).

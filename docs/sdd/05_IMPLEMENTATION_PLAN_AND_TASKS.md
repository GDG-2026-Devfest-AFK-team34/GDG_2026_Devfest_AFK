---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - CommonGround
  - SDD
  - Tasks
  - Roadmap
---

# 05. SDD Implementation Plan, Task DAG (`CG-01`~`CG-12`) & Repo Gap Analysis

> 상위 인덱스: [[00_SDD_INDEX]] · 헌법: [[01_CONSTITUTION]] · 명세: [[02_REQUIREMENTS_SPEC]], [[03_ARCHITECTURE_AND_DATA_SPEC]], [[04_API_MCP_AND_UI_SPEC]]  
> 근거: `CommonGround_Dev_Pack/docs/development.md` §18, §20–21, §24 · `docs/agent.md` §3 · `docs/claude.md` §3–4

## 1. 작업 의존성 그래프 (`CG-01` ~ `CG-12`)

```mermaid
flowchart LR
    CG01["CG-01 공용 타입·스키마"] --> CG02["CG-02 DB·제약·seed"]
    CG01 --> CG03["CG-03 세션·토큰 Auth"]
    CG01 --> CG04["CG-04 입력·결과 UI"]
    CG01 --> CG05["CG-05 구조 Diff"]
    CG05 --> CG06["CG-06 AI·근거 검증"]
    CG02 --> CG07["CG-07 제안·분석 저장"]
    CG03 --> CG07
    CG06 --> CG07
    CG02 --> CG08["CG-08 승인·수신자 RPC"]
    CG03 --> CG08
    CG03 --> CG09["CG-09 MCP 도구 10종"]
    CG07 --> CG09
    CG08 --> CG09
    CG08 --> CG10["CG-10 보고·확인·활성화"]
    CG04 --> CG11["CG-11 UI 실연동 3단계"]
    CG07 --> CG11
    CG08 --> CG11
    CG01 --> CG12["CG-12 회귀·E2E·사용자 측정"]
    CG11 --> CG12
    CG09 --> CG12
```

---

## 2. 작업 분해 · 역할 매핑 · 난이도별 모델/Effort 배정

5인 팀 기준(`CommonGround_Dev_Pack`)과 현재 원격 `pj-x99-pr9` 4-Pane 멀티 에이전트(`Orchestrator`, `engine`, `ui`, `qa`)를 1:1로 매핑하고, 각 작업의 난이도에 맞는 서브에이전트 `model`/`effort`를 지정한다(`AGENTS.md` §2.4 준수).

| 작업 ID | 선행 | 관련 `REQ` | 5인 담당 | 원격 4-Pane 매핑 | 소유 경로 | 난이도 · 추천 `model/effort` | 완료 기준 (DoD) |
| :---: | --- | --- | --- | --- | --- | :---: | --- |
| **CG-01** | 없음 | `REQ-CON-01` | Lead | `engine` (Lead 통합) | `src/domain/` | `hard` (`opus`/`high`) | 상태 enum·`ContractDocument`·`AuthContext`·DTO Zod 스키마 합의 및 `tsc` 0에러 |
| **CG-02** | CG-01 | `REQ-DEMO-01`, `REQ-CON-02` | Lead | `engine` | `supabase/migrations/`, `src/server/repositories/` | `hard` (`opus`/`high`) | 11테이블·4개 핵심 unique 인덱스·Fixture A/B seed 및 5역할 조회 통과 |
| **CG-03** | CG-01 | `REQ-AUTH-01`, `REQ-DEMO-01` | MCP | `engine` | `src/server/auth/` | `hard` (`opus`/`high`) | 토큰 해시·HttpOnly 데모 세션·프로젝트 A/B 격리(404) 테스트 통과 |
| **CG-04** | CG-01 | `REQ-UX-01`, `REQ-DEMO-02` | Frontend | `ui` | `src/features/`, `src/components/`, `src/app/` | `medium` (`sonnet`/`medium`) | 디자인 토큰·10개 컴포넌트 골격·native 입력·fixture 화면 접근 가능 |
| **CG-05** | CG-01 | `REQ-CON-03`, `REQ-ANA-01` | AI | `engine` | `src/server/analysis/diff.ts` | `medium` (`sonnet`/`medium`) | `U01`, `U02`, `U07` 통과 (삭제/타입변경/추가/$ref 거절/깊이 5) |
| **CG-06** | CG-05 | `REQ-ANA-02~06` | AI | `engine` | `src/server/analysis/` | `hard` (`opus`/`high`) | Gemini Structured Output + `U03`~`U06` 통과 (전수 taskId·인용 해시 검증·`unknown` 유지) |
| **CG-07** | CG-02,03,06 | `REQ-ANA-05`, `REQ-DEMO-03` | Lead | `engine` | `src/server/services/`, `src/app/api/v1/changes/` | `hard` (`opus`/`high`) | 스냅샷 저장·`I01`, `I12` stale 분석 거절·90초 중단 복구 |
| **CG-08** | CG-02,03 | `REQ-APP-01~02`, `REQ-INB-01` | Lead | `engine` | `src/server/services/approval*`, DB RPC | `critical` (`opus`/`xhigh`) | `I02`~`I05`, `I14` 통과 (원자성·멱등성·단일 승인·`active_version_id` 불변) |
| **CG-09** | CG-03,07,08 | `REQ-MCP-01~02` | MCP | `engine` | `src/server/mcp/`, `src/app/api/mcp/` | `hard` (`opus`/`high`) | `mcp-handler` 10개 도구(owner 권한 미노출) + 두 독립 클라이언트 교차 smoke 통과 |
| **CG-10** | CG-08 | `REQ-INB-02~04`, `REQ-ACT-01` | Lead/MCP | `engine` | `src/server/services/`, `src/app/api/v1/recipients/` | `hard` (`opus`/`high`) | `U08`, `I06`~`I08`, `I13` 통과 (보고만으로 활성화 불가·해시 변경 시 확인 무효) |
| **CG-11** | CG-04,07,08 | `REQ-DEMO-01~04`, `REQ-UX-02` | Frontend | `ui` | `src/app/demo/`, `src/features/`, `src/components/` | `medium` (`sonnet`/`high`) | `/demo` 3단계 실제 API 완주 · 오류/재시도 · `390px` 모바일 완주 |
| **CG-12** | 병렬 시작 | `REQ-EVAL-01`, 전체 `AC-*` | QA/Eval | `qa` | `fixtures/`, `tests/`, `docs/evaluation/` | `medium` (`sonnet`/`medium`) | `U01–U08`·`I01–I15`·Playwright E2E·외부 3인 관찰 기록 완성 |

---

## 3. 현재 원격 코드(`pj-x99-pr9`) vs 정식 `CommonGround_Dev_Pack` SDD 갭 분석

현재 `/home/pj/dev/GDG_2026_Devfest_AFK`에서 실행 중인 초기 MVP와 `CommonGround_Dev_Pack` 정식 SDD 사이의 차이를 정확히 식별해 둔다. **SDD 기준으로 코드와 명세의 불일치를 숨기지 않고 단계적으로 수렴시킨다.**

| 영역 | 현재 프로토타입 (`GDG_2026_Devfest_AFK`) | 정식 SDD (`CommonGround_Dev_Pack`) | 갭 심각도 & 수렴 방향 |
| --- | --- | --- | --- |
| **1. 진입 경로 & 3단계 심사 UX** | `/` 단일 워크스페이스(5개 탭), 프리셋 클릭 즉시 분석 | `/` (`예시 프로젝트로 체험`) → `/demo` (1.예시 로드 → 2.변경 영향 분석 → 3.검토한 대상에게 변경 요청 등록) | **높음 (P0)** — `/` 또는 `/demo`에서 정확히 명세된 버튼 문구·placeholder·3단계 흐름 제공 필요 |
| **2. 판정 체계 (`unknown` vs `no_evidence`)** | `affected` vs `safe` 중심, `confidence %` 표시 | `affected \| possible \| no_evidence \| unknown` 4단계, Export=`unknown`, Auth=`no_evidence`, **`%` 신뢰도 금지** | **높음 (P0)** — `INV-07` 준수 위해 4단계 판정·범위 표기 도입 및 `%` 제거 |
| **3. AI 실패 투명성 & 근거 검증** | `GEMINI_API_KEY` 부재 시 결정론적 폴백을 정상 분석처럼 반환 | AI 실패 시 “구조 검사만 완료 · AI 분석 실패” 표시(`INV-06`), 원문 인용 `quote`+줄 번호+`sourceHash` 검증(`INV-08`) | **높음 (P0)** — 인용 검증기 구현 및 AI 실패 상태 명시 분리 |
| **4. 승인 ≠ 활성화 & 보고 ≠ 확인** | 승인 버튼 클릭 시 상태 전환, 활성화 별도 게이트 미분리 | `draft/analyzed/approved/activated/rejected/cancelled` + `pending..reported..confirmed(report_hash)` 엄격 분리 | **높음 (P0)** — `INV-03`, `INV-04` 상태 머신 반영 |
| **5. 영속 저장소 & 격리** | `localStorage` + 메모리 API (`/api/analyze`, `/api/mcp`) | Supabase PostgreSQL 11테이블 + HttpOnly 쿠키 데모 격리 + 트랜잭션/잠금 | **중~높음 (인프라 의존)** — Supabase 자격증명 확보 시 즉시 전환, 미확보 시 `Repository` 어댑터 유지 및 발표에 정직 표기(`GOV-01`) |
| **6. 디자인 톤 & 접근성** | 다크 슬레이트 UI + SVG 의존성 그래프 중심 | 라이트 클린 토큰(`#F5F7FA` / `#12243A` / `#087F8C`), 표·근거 카드 우선, native control ≥44px | **중간 (P0/P1)** — 핵심 경로에서 표·근거 카드·native control·390px 모바일 보장 |
| **7. 공식 MCP 프로토콜** | 커스텀 REST JSON `/api/mcp` | 공식 `mcp-handler` 2.x stateless MCP + Bearer 토큰 + 2클라이언트 검증 | **중간 (P0)** — `mcp-handler` 전환 전에는 REST 시뮬레이션임을 구분 표기(`INV-12`) |

### Sprint 1 QA 실측 발견 사항 반영 (`15:00 KST` 기준 `.workflow-runtime/handoffs/qa.md`)
- **`tests/e2e-smoke.mjs` 1차 실행 결과**: `10 PASS + 1 XFAIL` (0 console/page errors, 0 failed `/api/`).
- **발견된 즉시 수정 결함 (Sprint 2 최우선)**:
  1. **`BUG-1` (P0 영속성 결함)**: `CommonGroundWorkspace.tsx` 마운트 시 save `useEffect`가 `setTimeout(0)` 로드보다 먼저 실행돼 `localStorage`를 초기값으로 덮어씀 → `hydrated` 가드로 해결(11/11 통과 확인).
  2. **모바일 `390px` 탭 3/5 숨김** → `DESIGN.md` §6(모바일 390px 완주, 768px 미만 상단 링크화) 위반 → 즉시 수정.
  3. **대시보드 `최종 승인` 후 피드백 배지 부재** + 클립보드 복사 실패 시 다운로드 폴백 추가 + `matchedSignals` 중복 제거.
  4. **인프라 안정화**: `worker-ralph.sh` / `orchestrator.sh`의 임시 Next.js 서버 종료를 `setsid` + `kill -- -PGID`로 전환해 포트 `:3098`/`:3099` 잔류 방지.

### 당일 남은 시간(15:00~17:30 KST, 약 2.5시간) 실행 권장 슬라이스
현장 30분 순연을 고려해도 실질 구현 가능 시간은 **3시간 미만**이므로 `01_CONSTITUTION.md` §5의 축소 헌법을 적용해 아래 순서로 Sprint 2 → Sprint 3을 투입한다:

1. **Sprint 2 (SDD 핵심 정합성 수렴 — 최우선)**:
   - `engine`: `ContractDocument` 검증(`$ref` 거절, 깊이 5), 구조 diff(JSON pointer), 4단계 `ImpactVerdict`(`affected/possible/no_evidence/unknown` + Fixture A 5역할 Export 포함 + Fixture B `amount` 원→천 원), 원문 인용·해시 검증, `AI 실패` 명시 구분, `approved`≠`activated` & `reported`≠`confirmed(report_hash)` 상태 머신 구현.
   - `ui`: `/demo` 3단계 심사 경로(정확한 버튼·placeholder·완료 문구), `DiffTable` + `EvidenceCard` + `RecipientTable`, 라이트/고대비 명도 검증, `unknown`/`no_evidence` 정직한 문구, `%` 신뢰도 제거, 390px 모바일 완주.
   - `qa`: `U01–U08` 규칙 테스트 + `/demo` 3단계 Playwright E2E + 모바일 390px 검증 + 외부 3인 관찰 시트 준비.
2. **Sprint 3 (영속성·MCP·최종 배포 및 현장 검증)**:
   - Supabase DB 자격증명 연결 가능 시 11테이블 migration + `approve_change` 원자 RPC + HttpOnly 데모 격리 연결.
   - `mcp-handler` 2.x 실제 MCP 2클라이언트 smoke test(`smoke:mcp`).
   - Vercel 프로덕션 배포 URL에서 Playwright 3단계·모바일·오류 경로 최종 검증 + 외부 3인 관찰 기록 정리.

---

## 4. `package.json` 실행 계약 (`development.md` §18.3)

최종 SDD 기준 스크립트(현재 레포에는 `dev`, `build`, `start`, `lint`, `typecheck`만 존재하며 아래 나머지는 구현 시 추가한다):
- 기존 구현됨: `dev`, `build`, `start`, `lint`, `typecheck`
- SDD 추가 대상: `test` (`vitest run`), `test:e2e` (`playwright test`), `seed:demo`, `bootstrap:project`, `smoke:mcp`

## 5. 서버 환경변수 계약 (`development.md` §18.2)

| 변수명 | 공개 여부 | 용도 |
| --- | :---: | --- |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | 서버 전용 | PostgreSQL 연결 및 관리 접근 |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | 서버 전용 | 실제 AI 영향 분석 모델 호출 |
| `TOKEN_HASH_SECRET`, `APP_ORIGIN` | 서버 전용 | 자격증명 해시 · 동일 출처 검증 |
| `DEMO_ENABLED`, `DEMO_SESSION_TTL_HOURS`, `AI_REQUEST_TIMEOUT_MS` | 서버 전용 | 데모 제한(24h) 및 AI 타임아웃 |

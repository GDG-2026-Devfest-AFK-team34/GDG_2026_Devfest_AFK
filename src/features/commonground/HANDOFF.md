# Frontend handoff — CG-04 / CG-11 (branch `feat/frontend`)

## 심사 경로 (3단계)
1. `/` → **예시 프로젝트로 체험** → `/demo` → **예시 프로젝트로 체험** (예시 불러오기 + 계약 편집기)
2. **변경 영향 분석** → 에이전트 영향 맵 · 구조 변경표 · 작업별 판정과 원문 근거
3. **검토한 대상에게 변경 요청 등록** → 수신함 항목 생성, 적용 중인 계약 유지 → **변경 상세**에서 보고·담당자 확인·활성화

## 데이터 소스 (fixture는 명시적으로만)
| `NEXT_PUBLIC_CG_DATA_SOURCE` | 동작 |
|---|---|
| (미설정, 기본) | 개발용 fixture 클라이언트. 화면 상단에 "개발용 fixture 모드 · 실제 AI 분석이 아닙니다" 배너. 분석은 브라우저 규칙 기반 구조 비교(`fixture-rule`), 에이전트 응답은 "예시 응답 재현" 표시. localStorage(`cg-dev-fixture-v1`) 저장 |
| `api` | `NEXT_PUBLIC_CG_API_BASE` + `/api/v1` 실제 호출. **실패 시 fixture로 대체하지 않고** 오류 원문과 재시도 표시 |

## 소유 파일
- `src/features/commonground/` — types(프런트 미러), labels, client(http/fixture), fixtures, hooks, demo, project pages, landing
- `src/components/cg/` — ui, DataSourceBanner, DiffTable, ImpactList, AgentImpactMap, ChangeEditor, RecipientPlanEditor, RecipientTable, DecisionPanel, EventList, ProjectShell
- `src/app/demo`, `src/app/projects/[id]/**`, `src/app/workspace`
- 공유 파일 수정(조율 필요): `src/app/page.tsx`(랜딩으로 교체, 기존 워크스페이스는 `/workspace`로 이동), `src/app/globals.css`(`cg-*` 토큰 추가만)

## 필요한 백엔드 엔드포인트 (`/api/v1`, `{data, meta}` / 오류 envelope, `Idempotency-Key`, `expectedRevision`)
| 메서드 | 경로 | 응답 data |
|---|---|---|
| POST | `/demo/session` | `{ projectId }` |
| GET | `/projects/:id/context` | `ProjectSnapshot` {project, contracts(versions, activeVersionId), tasks(snippets, contractRefs), agents, changes, recipients, contextRevision} |
| POST | `/changes` | `ChangeDTO` (draft) |
| PATCH | `/changes/:id` | `ChangeDTO` (proposalRevision 증가 → 기존 분석 stale) |
| GET | `/changes/:id` | `ChangeDetail` {change, analysis, recipients, events} |
| POST | `/changes/:id/analyze` | `AnalysisDTO` {engine, state, proposalRevision, diff, findings(verdict, evidence quote/line/hash), coverage} |
| POST | `/changes/:id/approve` | `{change, recipients}` — body {analysisId, expectedRevision, recipientPlan, excludedFindings} |
| POST | `/changes/:id/reject` | `ChangeDTO` — body {reason} |
| GET | `/changes/:id/activation-readiness` | `{ready, blockers[]}` **(개발 문서에 없음 — 추가 요청)** |
| POST | `/changes/:id/activate` | `ChangeDTO` |
| POST | `/recipients/:id/confirm` | body {expectedRevision, reportHash, note} |
| POST | `/recipients/:id/request-changes` | body {expectedRevision, reason} |

정확한 필드는 `src/features/commonground/types.ts` 참고. CG-01 공유 타입이 확정되면 이 파일을 공유 타입 import로 교체한다.

## 통합 블로커
1. `main` 스캐폴드(`src/types/commonground.ts`, `/api/analyze`, localStorage 전용 AGENTS.md 규칙)와 Dev Pack(`/api/v1`, DB 영속, fixture 대체 금지)의 계약이 다름 → 어느 쪽을 기준으로 할지 리드 결정 필요. 프런트는 Dev Pack 기준으로 구현.
2. CG-01 공유 타입 미확정 → 프런트 미러 타입 사용 중.
3. `/api/v1` 미구현 → 현재 fixture 모드로만 전체 흐름 동작.
4. `activation-readiness` 엔드포인트 추가 필요(또는 ChangeDetail에 포함).
5. `next.config.ts`의 Cache Components 때문에 동적 경로 파라미터는 클라이언트 `useParams` + `<Suspense>`로 읽음(`project/RouteParams.tsx`).

## 브라우저 테스트 결과 (2026-12-05, `next build && next start`, 내장 브라우저)
- ✅ 랜딩 → /demo → 예시 불러오기 → 분석: Frontend·Backend·Testing `수정 영향 확인`(원문 인용·행번호·hash), Auth `연관 미발견`, Export `자료 부족`, 기본 수신 4개
- ✅ 승인: "승인 완료 · 확인 요청 4개 생성 · 적용 중인 계약 v1 유지", 새로고침 후에도 상태 유지
- ✅ 변경 상세: 응답→작업 시작→결과 보고(예시 응답 재현 표시)→수정 요청(사유 필수, 대응 중 복귀)→재보고→담당자 확인, 차단 이유 목록 갱신, 4/4 확인 후에만 활성화 버튼 활성
- ✅ 활성화 후 계약 v2 적용 중, v1 "이전 버전"(테스트 중 발견해 수정)
- ✅ 시나리오 B(amount 단위): Frontend 주문 금액 표시 `영향 가능성`
- ✅ 제외 시 사유 필수, 미입력 시 등록 버튼 비활성
- ✅ 모바일 375px: /demo, 개요, 에이전트 — 가로 스크롤 없음
- ✅ 없는 프로젝트: "프로젝트를 찾을 수 없습니다 (404)" + 예시로 돌아가기
- ✅ api 모드(백엔드 없음): "서버에 연결하지 못했습니다…" 오류 + 다시 시도, fixture 대체 없음
- `npm run typecheck`, `eslint src`, `npm run build` 통과
- 미검증: 실제 백엔드 연동, 스크린리더 실기기, 실제 AI 엔진 응답 지연·실패 패턴

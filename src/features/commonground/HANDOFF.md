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


---

# Update 2 — 의도 동기화 (Product Direction Update) + 자동 진행 정책

## 무엇이 추가됐나
- **Intent 모델**: 기존 계약 모델을 재사용. `ContractView.type?: "API_CONTRACT" | "REQUIREMENT"`(없으면 API_CONTRACT), 요구사항 본문 `RequirementDocument { kind: "requirement", contractKey, statement, terms? }`. 버전에 `authorId`, 변경에 `proposedBy`.
- **Intent Diff**: 요구사항은 단어 단위 비교(`components/cg/IntentDiff.tsx`), API 계약은 기존 경로별 표.
- **Context Drift**: `snapshot.acknowledgements: ContextAck[]` {agentId, intentId, acknowledgedVersion, acknowledgedAt, source}. 최신 **승인** 버전(초안 제외, 활성화 전 후보는 따로 표시)과 비교해 SYNCED / STALE / UNKNOWN (`intent.ts#computeDrift`). 조회는 확인으로 치지 않음.
- **Semantic Handshake**: `RecipientDTO.handshake` {targetVersion, understoodIntent, affectedTasks, plannedChanges, concerns, responseStatus(ACCEPTED/NEEDS_CLARIFICATION/OBJECTED), source, alignment(ALIGNED/POSSIBLE_MISUNDERSTANDING/INSUFFICIENT_EVIDENCE, 참고용), humanResolution}. `RecipientDTO.acknowledgedVersion`.
- **검증 타임라인**: 전달 → 의도 확인 → 적용 계획 → 구현 보고 → 사람(또는 자동) 확인을 각각 따로 표시.
- **사람 확인 필요 목록**(개요): 확인 요청·이의·오해 가능성·차단·보고 확인 대기·STALE/UNKNOWN.
- **진행 방식** `project.approvalPolicy: "manual" | "auto"` — 팀 결정(12/05 카톡: 2단계 사람 승인은 병목 → 자동 방향).
  - auto: 분석 성공 → 자동 승인(연관 미발견 제외), 수락+ALIGNED+보고 → 자동 확인, 필수 확인 완료 → 자동 활성화.
  - 확인 요청·이의·오해 가능성·차단은 자동 진행을 멈추고 사람에게. 자동 처리는 `decidedBy / confirmedBy / activatedBy = "auto_policy"`로 기록.
  - ⚠️ Dev Pack 불변조건(사람 전용 승인·확인·활성화, INV-09)과 충돌 → **정책 실행은 서버에서**, 문서 개정 필요(리드 결정).
- 데모 시나리오: **요구사항 · 게시글 삭제 권한 제한**(기본 선택). "인증된 모든 사용자는 게시글을 삭제할 수 있다." → "게시글은 작성자와 관리자만 삭제할 수 있다." / 이유 "권한 없는 삭제를 막기 위해".

## 추가로 필요한 백엔드·MCP 인터페이스 (리드·MCP 담당과 조율)
| 대상 | 내용 |
|---|---|
| `GET /projects/:id/context` | `contracts[].type`, `versions[].authorId`, `acknowledgements[]`, `project.approvalPolicy`, `recipients[].handshake`, `recipients[].acknowledgedVersion` 포함 |
| `POST /recipients/:id/respond` | `action: "acknowledge"`에 `targetVersion` 추가 → ContextAck 저장 (MCP `respond_to_change` 재사용) |
| `POST /recipients/:id/handshake` (신규, 또는 respond 확장) | {targetVersion, understoodIntent, affectedTasks, plannedChanges, concerns, responseStatus} → 서버가 alignment(AI, 참고용) 계산 |
| `POST /recipients/:id/handshake/resolve` (신규, owner) | {expectedRevision, note} 사람의 답변 기록 |
| `PATCH /projects/:id/settings` (신규, owner) | {approvalPolicy} — 자동 정책은 서버가 실행 |
| `POST /changes` | `proposedBody`가 RequirementDocument일 수 있음 |
| AI 엔진 | 요구사항 문장 변경의 의미 영향 분석 + handshake 정렬 판단 (현재 프런트는 fixture 규칙) |

## 브라우저 테스트 결과 (2026-12-05, `next build && next start`)
- ✅ 요구사항 시나리오 분석: Frontend 게시글 삭제 버튼 / Backend 삭제 API / Testing 삭제 테스트 `수정 영향 확인`(원문 인용 + 다음 행동), Auth·기타 작업 `연관 미발견`, Export `자료 부족`. 요약 "요구사항 문장 변경 · 코드·스키마 변경 없음".
- ✅ Intent Diff: 삭제·추가 표현 강조 + 변경 이유.
- ✅ 승인 후 Drift: Frontend·Backend STALE, Testing·Export UNKNOWN → 수신 확인 후 해당 에이전트 SYNCED (v2, 활성화 전 후보 표시).
- ✅ Handshake: Frontend ACCEPTED·ALIGNED / Testing NEEDS_CLARIFICATION·POSSIBLE_MISUNDERSTANDING("관리자" 누락) → 결정 패널 활성화 차단 사유 + 개요 "사람 확인 필요"에 표시.
- ✅ 자동 진행: 분석 직후 "자동 정책으로 승인", Frontend·Backend 보고 즉시 "자동 확인(정책)", Testing·Export는 사람 확인 대기로 멈춤.
- ✅ 기존 API 계약 시나리오(Fixture A/B)와 1차 테스트 항목 유지, typecheck·eslint·build 통과.
- 미검증: 실제 백엔드/AI/MCP 연동, 모바일 390px에서 새 카드 레이아웃 재확인.


---

# Update 3 — GPT·Gemini 최종 리뷰 반영 + main 병합

## 라우트 (main 병합 기준)
- `/` = 리드의 기존 워크스페이스 그대로 (QA E2E가 `/`를 검사하므로 변경하지 않음). 루트를 무엇으로 할지는 리드 결정.
- 프런트 신규 화면: `/intro`(소개), `/demo`(심사 3단계 + 4단계), `/projects/[id]/{overview,contracts,changes,agents}`.

## 리뷰 반영 (GPT·Gemini 공통 지적)
- `/demo` 4단계 추가: 영향받는 에이전트의 이해 내용 받기 → Testing "관리자" 누락 감지 → 사람 답변 → 답변 반영해 다시 제출 → ALIGNED.
- 정렬 표기 정직화: "키워드 대조 · 의미 검증 전 (규칙 기반, 실제 AI 아님)", 찾지 못한 핵심 단어 강조. 검사는 이해 내용만 대조(적용 계획 단어로 누락을 가리지 않음).
- 자동 정책 래퍼: 후속 자동 단계 실패 시 이미 저장된 결과를 그대로 반환하고 사람 처리로 남김. 영향 대상 0이면 자동 승인하지 않음.
- Drift 라벨 "STALE · 승인본 미확인".
- 이미 처리됨: 활성화는 모든 필수 수신자의 보고+확인 후에만 가능(미응답 에이전트가 있으면 차단).

## 서버 구현 시 꼭 지킬 것 (리뷰 결과)
- 자동 확인은 **AI 의미 정렬** 결과로 판단해야 한다. 키워드 대조만으로 자동 확인하지 말 것.
- 자동 승인·확인·활성화는 서버 트랜잭션 한 번으로 처리하고, 쓰기 시점에 readiness·정책·revision을 재검증할 것.
- ContextAck는 versionId 기준으로 저장(무효화된 후보 확인이 다른 버전을 덮지 않게).

## 테스트 (2026-12-05, main 병합 후)
- typecheck · eslint · build 통과.
- QA `tests/e2e-smoke.mjs`: 8 PASS / 3 FAIL — **병합 전 순수 main(cd0b24e)도 동일한 3개 FAIL**(4. impact result panel, 6a. localStorage, 8. AGENTS.md export 버튼). 프런트 병합에 의한 회귀 아님 → QA/엔진 담당 확인 필요.
- 브라우저: `/`는 기존 워크스페이스, `/demo` 1~4단계와 해소 루프 정상.


---

# Update 4 — 핵심/일반 의도 구분 + 결정 카드 + 변경 전·후 미리보기

팀 결정(2026-12-05 오후 단톡): 중요한 기획 의도는 사람이 결정하고, 자잘한 것은 AI가 알아서 한다. 사람이 결정할 때는 AI가 요약·예상 결과·문제점을 보여 주고 결과를 미리 보여 준다. 승인 요청이 여러 번 오면 읽지 않고 수락하게 되므로 사람 개입은 최소화한다.

## 바뀐 동작
- 의도마다 `importance: "CORE" | "MINOR"` (없으면 REQUIREMENT → CORE, API_CONTRACT → MINOR).
- 자동 진행(auto, 이제 `/demo` 기본값): **MINOR는 분석 후 자동 승인**, **CORE는 분석 후 멈추고 사람이 결정 카드를 보고 1회 승인**. 승인 이후 확인·보고·활성화는 기존 자동 규칙 그대로 (예외만 사람).
- 결정 카드(`DecisionBriefCard`): 한 줄 요약 / 진행하면 / 확인할 위험 / 미리보기. `/demo` 3단계와 변경 상세 상단에 표시. 수신 계획 편집은 "세부 조정 (선택)"으로 접음.
- 미리보기(`ChangePreview`): 변경 전·후 토글. 백엔드 동작은 역할별 권한 표, 프런트는 역할별 버튼 노출 모형. "실제 코드 실행 결과가 아님" 표기.
- 개요 "사람 확인 필요"에 **결정 대기**(분석 완료·미승인 변경) 추가. 의도 목록·변경 상세에 중요도 배지.

## 백엔드/AI에 추가로 필요한 필드
| 대상 | 필드 |
|---|---|
| `contracts[]` (context) | `importance?: "CORE" \| "MINOR"` |
| `AnalysisDTO` (GET /changes/:id, analyze 응답) | `decisionBrief?: { headline, expectedOutcomes[], risks[], preview?: { kind:"permission_matrix", action, rows:[{role, before, after, note?}] } \| null, engine }` — AI가 생성 |
| 자동 정책(서버) | CORE 의도 변경은 자동 승인 금지 (INV-09 사람 승인과 일치) |

- fixture: 제안이 예시 시나리오와 정확히 같을 때만 준비된 예시 요약(`engine: "fixture-example"`, "예시 요약 · 실제 AI 아님" 표기). 그 밖에는 분석 판정만 다시 정리(`fixture-rule`), 판단을 지어내지 않음.

## 테스트 (2026-12-05)
- typecheck · eslint · build 통과.
- QA `tests/e2e-smoke.mjs`(최신 main 41f9bea 기준): **11 PASS / 0 FAIL**.
- 브라우저: 게시글 삭제(CORE) → 결정 카드에서 멈춤 → 미리보기 전·후 토글(삭제 버튼 3곳→2곳) → 1회 승인 → 4단계 이해 확인 정상. user.read(MINOR) → 사람 개입 없이 자동 승인. 개요 "결정 대기" → 변경 상세 결정 카드 표시.


---

# Update 5 — 핵심 판단: ① 등록된 중요도 + ② 규칙 상향

## 규칙 (`fixtures/fixture-importance.ts`, 서버가 같은 규칙을 실행하는 것이 목표)
- ① 출발점: 의도의 `importance`, 없으면 요구사항 = CORE, API 계약 = MINOR. owner가 의도 화면에서 지정(`setIntentImportance`).
- ② MINOR여도 하나라도 해당하면 이번 변경은 CORE로 상향:
  - 바뀐 내용에 권한·보안 / 결제·금액 / 개인정보 관련 단어
  - 수정 필요(affected) 작업을 가진 에이전트 3곳 이상
  - 필드 삭제 · 타입 변경 · 필수 항목 변경(깨지는 변경)
- 규칙은 올리기만 한다. CORE → MINOR는 owner만(의도 중요도 변경). 의도를 찾지 못하면 CORE.
- 판정 결과 `AnalysisDTO.importance = { level, base, reasons[], escalated, engine }` → 자동 정책은 `level`로 판단, 결정 카드에 "왜 핵심인가" 표시.

## 백엔드에 필요한 것 (추가)
| 대상 | 내용 |
|---|---|
| analyze 응답 | `importance: { level, base, reasons[], escalated, engine }` |
| `PATCH /intents/:id` 🆕 (owner, 가정) | `{ importance: "CORE" \| "MINOR" }` |
| 자동 정책 | `importance.level === "CORE"`면 자동 승인 금지 |
| 데모 세션 | 시나리오 `user-avatar-optional`(선택 필드 추가, 일반 → 자동) 추가 필요 |

## 테스트 (2026-12-05)
- typecheck · eslint · build 통과, QA `e2e-smoke` 11/11.
- 브라우저(자동 진행): 게시글 삭제 → 핵심(등록 + 권한 "관리자" + 수정 에이전트 3곳) 멈춤 / avatarUrl 추가 → 일반 → 자동 승인 / name→fullName → 상향(깨지는 변경 + 3곳) 멈춤 / amount 단위 → 상향(금액) 멈춤.

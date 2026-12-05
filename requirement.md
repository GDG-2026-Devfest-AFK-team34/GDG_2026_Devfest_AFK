# requirement.md — CommonGround MVP Specification (Ralph / `/goal` Loop Ready)

## 1. 목표 (Goal)
**"Git은 코드를 동기화하지만, CommonGround는 개발 의도와 기술적 결정을 동기화한다."**

개발자·AI 에이전트·1~2인 빌더가 함께 작업할 때 발생하는 **변경 의도 단절 및 인터페이스 충돌**을 실시간으로 탐지·조율하는 웹 플랫폼 **CommonGround**를 구축하고 Vercel에 배포한다.

사용자가 기술적 결정·API 계약·기획 스펙 변경을 등록하면:
1. **영향 분석 엔진(Impact Engine)** 이 어떤 역할/에이전트/모듈이 영향을 받는지 자동 분류하고,
2. **에이전트 인박스(Agent Inbox)** 로 수정 요청과 검증 체크리스트를 전달하며,
3. **인간 관제 대시보드(Human Dashboard)** 에서 사람이 변경 요약과 테스트 결과를 확인하고 최종 승인할 수 있어야 한다.

---

## 2. 구현 기능 범위 (Scope)

### Core 1. Shared Memory (프로젝트 공유 기억)
- 프로젝트의 기술적 결정·개발 규칙·기획 정책을 버전별로 관리 (`id`, `version`, `title`, `rule`, `rationale`, `author`, `tags`, `updatedAt`)
- UI에서 새 공유 결정 추가 및 기존 결정 수정 시 즉시 영향 분석과 연동

### Core 2. Contract Registry (인터페이스 계약 관리)
- API/스키마/워크플로우 계약 목록 및 `Before` vs `After` JSON/스키마 비교 뷰
- 소비자(Consumer) 모듈/에이전트 매핑 표시

### Core 3. Impact Engine (하이브리드 변경 영향 분석 엔진) — 핵심
- **결정론적 분석 + 시맨틱/AI 하이브리드**:
  - JSON/필드 변경(예: `user.name` → `user.fullName`)은 구조/키 diff로 정확히 영향 모듈 추론
  - 자연어 변경 의도/기획 변경은 키워드/의존성 그래프 + (선택적 `GEMINI_API_KEY` 시) Gemini API로 영향 범위 분석
- **시각화**: 영향받는 에이전트/모듈과 영향 없는(Safe) 모듈을 한눈에 구분하는 인터랙티브 의존성 그래프 + 영향 카드
- **1-Click 프리셋 3종 + 커스텀 입력**:
  1. `[개발팀] User API 스키마 변경 (user.name → user.fullName)` — Frontend·Testing 영향 / Auth·DB 영향 없음
  2. `[1인/소팀 빌더] 요금제·인증 정책 변경 (Free → Pro 권한 분리)` — 결제·프론트·문서 영향 / 코어 분석 엔진 안전
  3. `[직접 입력] 자유 변경 제안 등록` — 사용자가 직접 변경 제목, Before/After 스펙 또는 자연어 의도를 입력해 실시간 분석

### Core 4. Agent Inbox (에이전트 간 소통 & 대응 흐름)
- 5개 역할/에이전트(`Frontend`, `Backend`, `Database`, `Auth`, `Testing`)별 Inbox 필터 및 미확인 알림 배지
- 각 요청 카드에서 **수락 & 코드/테스트 반영 시뮬레이션**, **이의 제기(코멘트 입력)**, **검증 완료 보고(`report_completion`)** 상태 전환 가능

### Core 5. Human Dashboard & MCP/Context Export
- 사람이 모든 로그를 읽지 않고 **승인 대기 카드·영향 요약·검증 통과 여부**만 보고 `최종 승인(Approve)` / `반려(Request Changes)` 처리
- **생산성 임팩트 지표(C)**: 감지된 잠재 버그/충돌 수, 절감된 조율 메시지 수, 예상 절약 시간(분) 실시간 집계
- **실전 연계 Export**: 현재 프로젝트의 공유 기억 + 계약을 `AGENTS.md` / `MCP Tool Schema (7종 JSON)` 형태로 원클릭 복사·다운로드 제공 (API Route `/api/mcp` 또는 `/api/analyze` 포함)

---

## 3. 완료 기준 / 종료 조건 (Definition of Done)
- [ ] `npm run typecheck` 에러 0건 통과
- [ ] `npm run build` 프로덕션 빌드 성공
- [ ] 로그인/회원가입 없이 첫 화면에서 바로 모든 핵심 기능 체험 가능
- [ ] 프리셋 전환 및 커스텀 변경 제안 등록 시 Impact Engine이 실제로 영향/비영향 모듈을 재계산하여 UI에 반영
- [ ] `변경 등록 → 영향 분석 → Inbox 수락/검증 보고 → Human Dashboard 최종 승인` E2E 상태 전환이 끊김 없이 동작
- [ ] `localStorage` 상태 유지 + Reset(초기화) 버튼 제공
- [ ] 데스크톱/모바일 반응형 UI에서 깨짐·텍스트 겹침·콘솔 에러 없음

---

## 4. 하지 말 것 (Non-Goals / Guardrails)
- **외부 DB(Supabase/PostgreSQL 등) 필수 연결 금지**: 환경변수 미설정으로 Vercel 배포본이 죽는 일을 방지하기 위해 메모리/LocalStorage 기반 완결형으로 구현할 것
- **로그인 게이트/결제창/API 키 입력 강제 금지**: Playwright 심사 에이전트가 막히지 않아야 함
- **외부 CLI/에이전트 프로세스 자동 기동 시도 금지**
- **`localhost` 하드코딩 URL 금지**

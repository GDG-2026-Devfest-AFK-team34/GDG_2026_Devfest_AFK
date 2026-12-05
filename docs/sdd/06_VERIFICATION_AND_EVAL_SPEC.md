---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - CommonGround
  - SDD
  - Verification
  - Evaluation
---

# 06. Verification, Traceability Matrix & Field Evaluation Spec

> 상위 인덱스: [[00_SDD_INDEX]] · 헌법: [[01_CONSTITUTION]] · 요구사항: [[02_REQUIREMENTS_SPEC]] · 계획: [[05_IMPLEMENTATION_PLAN_AND_TASKS]]  
> 근거: `CommonGround_Dev_Pack/docs/development.md` §17, §22–23 · `docs/design.md` §21, §23 · `docs/agent.md` §11–12

## 1. 단위 · 규칙 테스트 명세 (`U01` ~ `U08`)

| ID | 입력 · 시나리오 | 기대 결과 | 검증 대상 |
| :---: | --- | --- | --- |
| **U01** | `name` 필드 제거 + 해당 `user.read` consumer 등록 | `affected` 판정 + 정확한 구조 diff 경로 및 코드 인용 | `REQ-CON-03`, `REQ-ANA-02` |
| **U02** | 응답 필드 추가만 존재 | 모든 등록 작업을 일괄 `affected`로 분류하지 않음 | `REQ-ANA-02` |
| **U03** | AI 응답에 입력 밖 `taskId`, 중복 `taskId`, 또는 입력 `task` 누락 | 세 경우 모두 `502 AI_OUTPUT_INVALID` 및 분석 실패 | `REQ-ANA-03`, `INV-08` |
| **U04** | AI 응답이 원문에 없는 거짓 인용문(`quote`) 또는 잘못된 줄 범위 반환 | 서버 인용 검증 실패 → 정상 분석 승인 차단 | `REQ-ANA-03`, `INV-08` |
| **U05** | 의존성 미선언 + 코드 조각 없음 작업(Export) | `unknown`(자료 부족) 분류 (`no_evidence` 금지) | `REQ-ANA-04`, `INV-07` |
| **U06** | Fixture B: `amount` 이름·타입 동일, `description` 단위(원→천 원) 변경 | 의미 영향(`possible`/`affected`) + 확인 질문 + 후보 본문에 새 단위 보존 | `REQ-ANA-02` |
| **U07** | 지원하지 않는 `$ref` 또는 깊이 6 초과 스키마 입력 | `422 UNSUPPORTED_CONTRACT` 명확 오류 반환 | `REQ-CON-01` |
| **U08** | `confirmed` 이후 에이전트가 보고 본문 수정(`report_hash` 변경) | 기존 `confirmed` 자동 무효화 (`reported`로 전환) | `REQ-INB-03`, `INV-04` |

---

## 2. 상태 · 경합 · 권한 통합 테스트 명세 (`I01` ~ `I15`)

| ID | 시나리오 | 기대 결과 | 검증 대상 |
| :---: | --- | --- | --- |
| **I01** | 분석 도중 제안 본문/이유 수정 | 이전 분석 `stale`, 이전 `analysisId` 승인 `409 STALE_ANALYSIS` 거절 | `REQ-ANA-05`, `INV-10` |
| **I02** | 동일 `Idempotency-Key` + 동일 본문으로 승인 2회 요청 | 후보 버전·수신함 1회만 생성, 2회차는 기존 결과 반환(새 이벤트 없음) | `REQ-APP-02`, `INV-10` |
| **I03** | 동일 `Idempotency-Key` + 다른 승인 본문 요청 | `409 IDEMPOTENCY_MISMATCH` | `REQ-APP-02`, `INV-10` |
| **I04** | 동일 규약의 두 변경 제안 동시 승인 경합 | Partial Unique 제약으로 1개만 `approved`, 나머지는 `409 APPROVED_CHANGE_EXISTS` | `REQ-APP-02`, `INV-10` |
| **I05** | 승인 트랜잭션 중 수신자 insert 실패 | 후보 버전·수신자·상태 변경 전체 롤백 | `REQ-APP-02`, `INV-10` |
| **I06** | 에이전트 `reported`만 있고 `owner` 확인(`confirmed`) 없음 | 활성화 시도 `409 RECIPIENTS_NOT_CONFIRMED` 거절 | `REQ-ACT-01`, `INV-04` |
| **I07** | `confirmed` 이후 보고 수정 후 기존 상태로 활성화 시도 | 해시 불일치로 재확인 요구 및 활성화 거절 | `REQ-INB-04`, `INV-04` |
| **I08** | 활성화 직전 다른 경로로 기준 활성 규약 변경 | `409 ACTIVE_VERSION_CHANGED`, 덮어쓰기 없음 | `REQ-ACT-01`, `INV-10` |
| **I09** | 프로젝트 A 토큰으로 프로젝트 B 작업·분석·수신자 ID 접근 | 존재를 드러내지 않는 일관된 `404 NOT_FOUND` | `REQ-AUTH-01`, `INV-09` |
| **I10** | `agent` 토큰으로 `approve`/`confirm`/`activate` 호출 | `403 FORBIDDEN` | `REQ-AUTH-01`, `INV-09` |
| **I11** | 에이전트 B 토큰으로 에이전트 A의 `recipientId` 응답/보고 | `403`/`404` 거절 | `REQ-INB-02`, `INV-09` |
| **I12** | 분석 후 또는 승인 후 프로젝트 작업 생성·수정·삭제 | `context_revision++`, 오래된 승인/활성화 `409 CONTEXT_CHANGED` 거절 | `REQ-ANA-05`, `REQ-ACT-01` |
| **I13** | 보고 수정과 활성화 경합, 활성화 후 보고 수정 시도 | 고정 잠금으로 직렬화, 미확인 활성화 불가, 종료 상태(`activated`) 수정 `409 INVALID_STATE` | `REQ-ACT-01`, `INV-10` |
| **I14** | 수신 계획에 소유자 불일치·중복 배정·이유 없는 `unknown` 누락 | 승인 전체 거절, 부분 생성 0건 | `REQ-APP-01` |
| **I15** | 동시 이벤트 생성 + 반복 `GET /events`·`GET /inbox` polling | `event_seq` 기준 누락 없이 조회; polling·조회·멱등 재반환은 새 이벤트 0건 | `REQ-INB-01`, `REQ-UX-02`, `INV-05` |

---

## 3. 브라우저 E2E & MCP 연결 검증 (`E2E-01` ~ `E2E-15`, `MCP-T01` ~ `MCP-T06`)

> **실측 현황 (2026-12-05 15:00 KST, `agent/qa` Sprint 1 실행)**:
> `NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3098 node tests/e2e-smoke.mjs` 실행 결과 현재 프로토타입 기준 **10 PASS + 1 XFAIL** (`6a` reload persistence `BUG-1` 발견, 0 console/page errors, desktop+mobile 스크린샷 `.workflow-runtime/artifacts/{desktop,mobile}-impact.png` 저장). 아래 15개 항목은 `CommonGround_Dev_Pack/docs/design.md` §21 정식 SDD 기준 인수 목록이다.

### 3.1 화면 인수 기준 14항목 (`design.md` §21, Playwright 자동 검증)
- [ ] **E2E-01**: `/` `예시 프로젝트로 체험` → `변경 영향 분석` → `검토한 대상에게 변경 요청 등록` 3단계로 실제 change·inbox 생성 (새로고침 후 유지).
- [ ] **E2E-02**: 제안 계약 JSON 또는 변경 이유를 수정하면 고정 결과가 아니라 수정 입력 기반 결과가 반환된다.
- [ ] **E2E-03**: 분석 호출 실패 시 성공 화면으로 감추지 않고 오류 영역과 `다시 분석`을 표시한다.
- [ ] **E2E-04**: 승인 후 `적용 중 v1` 배지와 활성 규약은 유지되며 승인 상태만 바뀐다.
- [ ] **E2E-05**: 수신함 생성만으로 조회·응답·보고·담당자 확인 시각이 채워지지 않는다(`응답 대기` 유지).
- [ ] **E2E-06**: `결과 보고(reported)`와 `담당자 확인(confirmed)`이 구별되어 표시된다.
- [ ] **E2E-07**: 보고의 `영향 없음(not_applicable)` 주장에 근거가 없으면 자동 통과하지 않는다.
- [ ] **E2E-08**: 입력 수정 후 이전 분석 결과로 승인 시도 시 서버 정책에 따라 차단되고 `재분석 필요`가 표시된다.
- [ ] **E2E-09**: 증거 없는 소비자(Export)는 `자료 부족(unknown)`, 오래된 자료는 배지로 드러난다.
- [ ] **E2E-10**: `390px` 모바일 너비와 키보드만으로 핵심 3단계를 가로 스크롤 없이 완주한다.
- [ ] **E2E-11**: 핵심 경로가 로그인·업로드·새 탭·canvas·`contenteditable`·`select`를 요구하지 않는다.
- [ ] **E2E-12**: 활성화 조건 미충족 시 구체적 차단 이유가 버튼 위에 표시되고 활성 규약이 유지된다.
- [ ] **E2E-13**: 보고 해시가 바뀌면 과거 담당자 확인이 최신 보고의 확인으로 표시되지 않는다.
- [ ] **E2E-14**: 실제 MCP 이벤트와 시뮬레이션(예시 응답 재현) 이벤트가 명확히 구분 표시된다.
- [ ] **E2E-15 (격리)**: 두 개의 별도 브라우저 컨텍스트에서 `/demo` 생성 시 데이터가 서로 섞이지 않는다.

### 3.2 MCP 2-클라이언트 교차 검증 (`development.md` §14.3, §17.4)
- [ ] **MCP-T01**: 유효 토큰으로 `tools/list` 조회 시 에이전트 10종만 노출되고 사람 전용 6종 미노출.
- [ ] **MCP-T02**: 만료/잘못된 토큰 호출 시 `401` 거절.
- [ ] **MCP-T03**: 클라이언트 A가 작업 등록 및 변경 제안 → 웹 `owner` 승인 → 클라이언트 B가 `get_inbox`로 자기 요청 조회.
- [ ] **MCP-T04**: 클라이언트 B가 `respond_to_change(acknowledge)` 호출 → 웹 화면 상태가 `수신 확인`으로 갱신.
- [ ] **MCP-T05**: 클라이언트 B 토큰으로 클라이언트 A의 수신자 항목 응답 시도 → 거절.
- [ ] **MCP-T06**: 도구 업무 오류가 `isError: true` + `code`로 반환되며 정상 성공으로 포장되지 않음.

> **테스트 구분 원칙**: 단위/서비스 테스트에는 통제된 AI fixture를 주입할 수 있으나, 최소 1개의 live AI smoke test 및 live MCP 2-클라이언트 테스트를 별도 실행하고 두 결과를 구분해 보고한다.

---

## 4. End-to-End Traceability Matrix (추적성 매트릭스)

| 요구사항 | 불변조건 | 구현 태스크 | 검증 테스트 |
| --- | --- | --- | --- |
| `REQ-DEMO-01~04` | `INV-02`, `INV-03`, `INV-06` | `CG-02`, `CG-03`, `CG-04`, `CG-11` | `E2E-01~05`, `E2E-11`, `E2E-15` |
| `REQ-CON-01~03` | `INV-07` | `CG-01`, `CG-05` | `U01`, `U02`, `U07` |
| `REQ-ANA-01~06` | `INV-06`, `INV-07`, `INV-08`, `INV-11` | `CG-05`, `CG-06`, `CG-07` | `U03~U06`, `I01`, `I12`, `E2E-03`, `E2E-08~09` |
| `REQ-APP-01~02` | `INV-03`, `INV-10` | `CG-08` | `I02~I05`, `I14`, `E2E-04` |
| `REQ-INB-01~04` | `INV-04`, `INV-05`, `INV-09` | `CG-08`, `CG-10` | `U08`, `I07`, `I11`, `I15`, `E2E-05~07`, `E2E-13` |
| `REQ-ACT-01` | `INV-03`, `INV-04`, `INV-10` | `CG-10` | `I06`, `I08`, `I12`, `I13`, `E2E-12` |
| `REQ-MCP-01~02` | `INV-01`, `INV-09`, `INV-12` | `CG-09` | `MCP-T01~T06`, `E2E-14` |
| `REQ-AUTH-01` | `INV-09` | `CG-03` | `I09`, `I10`, `I11` |
| `REQ-UX-01~02` | `INV-05`, `INV-12` | `CG-04`, `CG-11` | `E2E-10`, `E2E-11`, `I15` |
| `REQ-EVAL-01` | `INV-12` | `CG-12` | 현장 3인 교차 실험 기록표 |

---

## 5. 현장 외부 사용자 3인 평가 프로토콜 (`development.md` §22, `design.md` §23)

- **참여자**: 팀 외부 해커톤 참가자 최소 3명 (자체 팀 사용 결과는 분리 기록).
- **사전 질문**: ① `최근 일주일 동안 인터페이스 변경을 몇 번 공유했나요?` ② `무엇을 확인하다 시간이 들었나요?`
- **라틴 방진 교차 설계** (동일 난도 필드 변경 3세트 A/B/C, 동일 자료 제공, 일반 AI에도 전체 문맥 제공):

| 참가자 | 1번째 조건 | 2번째 조건 | 3번째 조건 |
| :---: | --- | --- | --- |
| 참가자 1 | 수동 A | 일반 AI B | CommonGround C |
| 참가자 2 | 일반 AI C | CommonGround A | 수동 B |
| 참가자 3 | CommonGround B | 수동 C | 일반 AI A |

- **측정 지표**: 영향 식별 시간, 요청 등록 완료 시간(복사·입력·읽기·검수 전체 포함), 누락된 소비자 수, 잘못된 영향 판정(오탐) 수, 판단 불가의 잘못된 안전 판정 수, 사람 개입 메시지 수, 검수 시간.
- **산출 공식**: `1인당 주간 절감 시간 = 실제 보고된 주간 빈도 × 검수 포함 1회 절감 시간` (미측정 항목은 절대 추측하지 않고 `미측정`으로 남김).

---

## 6. 최종 제출 Release Gate (`development.md` §23 & 루브릭 `(A+B+C)×D` 대응)

### 제품 게이트 (10항목)
- [ ] 임의의 지원 형식(`ContractDocument`) 입력을 실제 분석 가능
- [ ] 입력 밖 작업·담당자 환각 확정 차단
- [ ] 원문 인용 근거를 같은 페이지에서 확인 가능
- [ ] `unknown`과 `no_evidence`가 명확히 구분 표시됨
- [ ] 승인 시 후보 버전·수신함이 1회만 원자 생성됨
- [ ] 승인 직후 활성 규약(`active_version_id`) 유지
- [ ] 실제 에이전트가 자기 수신함 조회·확인 *(축소 시 “제출 범위 제외” 명시)*
- [ ] 반영 보고(`reported`)와 담당자 확인(`confirmed`) 분리 *(축소 시 범위 명시)*
- [ ] 활성화 전제 충족 시에만 전환 *(축소 시 범위 명시)*
- [ ] 활성화 ≠ 코드 병합/배포 안내 문구 표시

### 검증 · 전달 게이트 (8항목)
- [ ] 테스트 결과에 실제 실행 명령·환경·출력 요약 첨부
- [ ] 두 데모 방문자 프로젝트 데이터 격리 확인
- [ ] 두 실제 MCP 클라이언트 교차 연결 확인 (또는 미완 시 시뮬레이션과 명확 구분)
- [ ] **외부 배포 URL(Vercel, `localhost` 불가)**에서 `/demo` 3단계 재현 확인
- [ ] `390px` 모바일 뷰포트에서 핵심 내용·버튼 접근 확인
- [ ] 외부 3인 측정 결과 또는 미측정 한계 명시
- [ ] 저장소·로그·클라이언트 번들에 API 키·토큰·개인정보 미포함 확인
- [ ] README에 실행·환경변수·MCP 연결·현재 제약을 사실대로 기록

---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - CommonGround
  - SDD
  - Constitution
---

# 01. CommonGround SDD Constitution (불변 원칙 및 제품 헌법)

> 상위 인덱스: [[00_SDD_INDEX]] · 근거: `CommonGround_Dev_Pack/docs/{development.md, design.md, agent.md, claude.md}`, `참가자 가이드.pdf`

## 1. 제품 정체성 및 문제 정의

- **제품명**: **CommonGround**
- **한 문장 정의**: 여러 개발자의 코딩 에이전트가 함께 개발할 때, API·기술적 결정의 변경을 영향받는 작업과 연결하고 전달·반영·담당자 확인을 추적하는 협업 도구.
- **핵심 슬로건**: *"Git synchronizes code. CommonGround synchronizes intent."* / *"개인의 AI가 만든 변경을 팀 전체가 놓치지 않게 한다."*
- **해결할 병목**: 프런트 AI가 `user.name`을 쓰고 백엔드 AI가 `user.fullName`으로 바꿀 때 Git 충돌 없이 병합되더라도 런타임/테스트가 깨지는 **변경 조율 병목**.
- **검증할 가설** *(아직 실측 완료 아님 — 당일 외부 3인 실험으로 검증)*:
  1. 영향받는 담당자 식별 시간 단축
  2. 사람이 작성하는 중간 전달 메시지 수 감소
  3. 정답 목록 대비 누락된 수정 작업 수 감소
  4. 남은 반영 작업 현황 파악 시간 단축
  5. AI 제안 검수 비용(오탐·수정)의 수용 가능 수준 유지

---

## 2. 12대 아키텍처·도메인 불변조건 (Invariants)

구현·리팩터링·UI 변경·테스트 어떤 단계에서도 아래 12개 불변조건을 위반할 수 없다.

| ID | 불변조건 | 위반 시 문제 | 출처 |
| :---: | --- | --- | --- |
| **INV-01** | **단일 서비스 계층**: 웹 REST(`/api/v1`)와 MCP(`/api/mcp`)는 `src/server/services`의 동일한 서비스 함수를 직접 호출한다. MCP handler가 자기 REST URL을 HTTP 재호출하지 않는다. | 상태 전이·인증·권한 로직 분기 및 불일치 | `development.md` §5.1, `agent.md` §6 |
| **INV-02** | **서버리스 영속 상태**: 프로젝트·규약·분석·수신함 상태는 모듈 전역 변수에 두지 않고 DB(PostgreSQL)에 영속 저장한다. | 서버리스 인스턴스 교체 시 데이터 유실·세션 오염 | `development.md` §5.3, §7.1 |
| **INV-03** | **승인(`approved`) ≠ 활성화(`activated`)**: 사람이 변경을 승인하면 불변 후보 버전과 수신함 항목만 생성되며, `contracts.active_version_id`는 유지된다. 활성화는 필수 보고의 담당자 확인 후 별도 실행한다. | 미반영 규약 조기 전환·활성 계약 오염 | `development.md` §8.2, `design.md` §1 |
| **INV-04** | **보고(`reported`) ≠ 확인(`confirmed`)**: 에이전트의 `report_completion`은 주장(`reported`)일 뿐이다. `confirmed`는 사람이 특정 `report_hash`를 검토한 기록이며 자동 테스트 완료 배지가 아니다. 보고 수정 시 기존 확인은 즉시 무효화된다. | 미검증 코드의 자동 통과 착시 | `development.md` §8.3, `design.md` §7 |
| **INV-05** | **조회 ≠ 수신 확인**: `GET /inbox`·`get_inbox` 조회는 순수 읽기이며 `status`를 `acknowledged`로 상향하거나 감사 이벤트를 생성하지 않는다. | 읽지 않은 요청을 확인 완료로 과장 | `development.md` §7.3, §8.3 |
| **INV-06** | **실패 은폐 금지**: AI 호출 실패·타임아웃·스키마 오류·거짓 인용 검증 실패를 고정된 성공 응답이나 예시 fixture로 감추지 않는다. 구조 diff만 끝났으면 “구조 검사만 완료 · AI 분석 실패”로 표시한다. | 심사/실사용 시 거짓 신뢰 제공 | `development.md` §9.7, `agent.md` §8 |
| **INV-07** | **정직한 판정과 범위 표현**: 자료 부족은 `unknown`, 제공 범위 내 연관 미발견은 `no_evidence`로 엄격 구분한다. “전체 영향 없음”, “모든 에이전트 안전”, “100% 호환”, 보정 없는 LLM 정확도 `%` 표기를 금지한다. | 거짓 안전 판정(False Negative) 유발 | `development.md` §6.2, §9.3, `design.md` §8 |
| **INV-08** | **근거 검증 의무**: AI 출력은 입력 `analyzedTaskIds`의 모든 `taskId`를 정확히 1회씩 포함해야 하며, 모든 `evidence`의 `sourceId`·원문 `quote`·줄 범위·`sourceHash`를 서버가 원문과 대조 검증한다. 불일치 시 분석 실패 처리한다. | 환각(Hallucination) 인용 기반 잘못된 승인 | `development.md` §9.2, §9.6 |
| **INV-09** | **서버 인증 문맥 강제**: `projectId`, `actorId`, `agentId`, `role`은 오직 서버가 검증한 토큰/HttpOnly 세션(`AuthContext`)에서만 결정한다. 요청 본문의 ID를 권한 증명으로 믿지 않으며, `approve/reject/cancel/confirm/request-changes/activate`는 MCP 에이전트 도구로 노출하지 않는다. | 타 프로젝트 침범 및 에이전트 자기 승인 | `development.md` §11.2, §12.2 |
| **INV-10** | **트랜잭션 경계·잠금 순서·멱등성**: 외부 AI 호출은 DB 트랜잭션 밖에서 실행한다. 상태 변경은 고정 잠금 순서(`projects → mutation_keys → contracts → changes → change_recipients/tasks`)를 따르고, 쓰기 API/MCP는 `Idempotency-Key`와 `expectedRevision`으로 중복·경합·stale 승인을 차단한다. | 데드락, 중복 수신함, stale 분석 승인 | `development.md` §13 |
| **INV-11** | **프롬프트 인젝션 격리**: 등록된 코드 조각·문서·변경 이유는 오직 분석 대상 데이터이며, 그 안의 지시문을 권한 변경이나 상태 전이 명령으로 실행하지 않는다. | 악의적 코드 주석을 통한 권한 우회 | `development.md` §9.5, `agent.md` §8 |
| **INV-12** | **표현과 사실의 구분 (금지하는 과장)**: “파일 작성≠실제 실행”, “수신함 저장≠상대 읽음”, “담당자 확인≠CI 통과”, “규약 활성화≠코드 병합/배포”, “시뮬레이션≠실제 MCP 연결”을 UI와 발표에서 명확히 구분하고 미측정 수치를 꾸며 쓰지 않는다. | 심사 감점 및 신뢰 상실 | `agent.md` §12, `design.md` §20 |

---

## 3. 해커톤 심사 및 운영 제약

1. **심사 공식**: `(A. 기획 의도대로 작동 + B. 사용자 확장성 + C. 생산성 임팩트) × D. 주제 적합성(1~10)` (창업가·엔지니어·투자자 AI 심사관 각 3회 = 9회 + 오거나이저 수동 검수, `참가자 가이드.pdf` p.15).
2. **Playwright 심사 경로**: 외부 공개 배포 URL(`localhost` 불가) 접속 즉시 로그인·설치·업로드 없이 **정확히 3단계 클릭**으로 완주 가능해야 한다:
   - ① `예시 프로젝트로 체험` → ② `변경 영향 분석` → ③ `검토한 대상에게 변경 요청 등록` (`design.md` §9, `development.md` §16.3).
3. **진행 리듬**: 40분 AFK 무인 개발 + 20분 점검 × 3회 + 마무리 (현장 공지 30분 순연 반영, 원 가이드 제출 마감 17:30 KST).
4. **보안·개인정보**: `Ticket_*`, `[티켓 확인]/`, `[결제내역]/` 및 개인 Obsidian 문서는 읽기 전용 아카이브. API 키·토큰·쿠키를 저장소·로그·클라이언트 번들에 절대 포함하지 않는다(`NEXT_PUBLIC_`에 비밀키 금지).

---

## 4. 명시적 Non-Goals (P0 범위 제외)

`development.md` §3.3, `design.md` §2 기준 아래 항목은 P0에서 구현하지 않는다:

- 전체 저장소 자동 인덱싱 및 완전한 호출 그래프
- 모든 프로그래밍 언어의 일반적 의미 충돌 탐지
- 실행 중이지 않은 코딩 에이전트 자동 기동·깨우기·무한 대화
- 서버에서의 임의 코드/셸 명령 실행, 자동 Git 병합, 실서비스 자동 배포
- GitHub App, Slack, Agent Mail 등 외부 메신저 발송(outbox) 연동
- 완전한 OpenAPI 3.x / `$ref` / 조합 스키마 지원 (`422 UNSUPPORTED_CONTRACT`로 명확 거절)
- ReactFlow, Canvas 편집기, `contenteditable`, 실시간 WebSocket 채팅, 소셜 로그인, OAuth, 결제, 파일 업로드, 벡터 DB·Redis·별도 작업 큐

---

## 5. 시간 부족 시 축소 헌법 (`development.md` §21, `design.md` §24)

4시간은 보장이 아닌 **작업 예산**이다. 남은 시간이 **3시간 미만**일 때 아래 원칙을 적용한다:

- **먼저 제외할 것 (우선순위 순)**: ① 의존성 그래프 ② 별도 에이전트 관리 페이지 ③ 자유 자연어 결정 레지스트리(ADR) ④ 두 번째 시나리오 UI 장식 ⑤ 외부 서비스 연동
- **절대 줄이면 안 되는 것 (Non-Negotiable Core)**:
  1. 실제 AI 호출과 출력·인용 검증
  2. 승인과 활성 버전(`active_version_id`)의 분리
  3. DB에 저장되는 수신함(`change_recipients`)과 브라우저별 데모 프로젝트 격리
  4. 프로젝트·에이전트 범위 권한 검사
  5. 실패를 숨기지 않는 UI 오류 처리
  6. 배포 URL에서의 핵심 3단계 동작 확인 및 최소 MCP `get_context`/`get_inbox` 두 클라이언트 검증
- **축소 시 발표 규칙**: 미완료된 반영 보고·담당자 확인·활성화는 숨기거나 체크하지 않고 **“이번 제출 범위 제외”**로 명시한다.

---

## 6. 멀티 에이전트 SDD 실행 헌법

1. **파일 소유권 분리**: 공용 파일(`package.json`, lockfile, `tsconfig`, 공용 타입, migration)은 통합 담당(Lead/Orchestrator)이 관리한다.
2. **역할·난이도별 모델/Effort 배정**: 모든 서브에이전트에 최고 모델을 일괄 고정하지 않고 역할과 난이도(`easy`→경량/low, `medium`→중급/medium, `hard`→상위/high, `critical`→상위/xhigh)에 맞춰 배정한다.
3. **컨텍스트 절감**: 매 실행은 자기 역할 프롬프트 + 태스크 명세 + 소유 경로 파일 + 짧은 핸드오프(`<35`줄)만 읽는다.
4. **검증 전 완료 보고 금지**: 실행한 명령·환경·결과와 실행하지 못한 항목을 반드시 분리해 보고한다.

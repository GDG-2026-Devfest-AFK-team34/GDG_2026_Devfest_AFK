---
created: 2026-12-05 14:55
tags:
  - DevFest2026
  - AFKathon
  - CommonGround
  - SDD
---

# 00. CommonGround SDD Master Index (Spec-Driven Development)

> **기준일**: 2026-12-05 (KST) · **대상**: 2026 DevFest: AFK - Away From Keyboard (Team 34)  
> **원본 근거**: `261205) 행사 당일/CommonGround_Dev_Pack/` 전체 (`development.md`, `design.md`, `agent.md`, `claude.md`, `README.md`), `TalkFile_CommonGround_Design.pdf`, `CommonGround_해커톤_제안서.pdf`, `261205 1330 중간 체크.md`, `261205 1356 아이디어 및 CommonGround 비교 정리.md`, `261205 1403 PM 의견 정리 및 팀 합의 제안서.md`, `참가자 가이드.pdf`

## 1. SDD 문서 패키지 구성

루트 6대 기준 문서(`CLAUDE.md`, `AGENTS.md`, `MEMORY.md`, `REQUIREMENTS.md`, `ARCHITECTURE.md`, `DESIGN.md`)가 빠른 진입점 역할을 하며, 아래 7종 상세 SDD 문서가 요구사항·설계·태스크·테스트의 단일 진실 원천(SSOT)을 이룬다. 모든 문서는 고유 식별자(`INV-*`, `REQ-*`, `NFR-*`, `CG-*`, `U*`, `I*`, `E2E-*`)로 연결되며, 구현 전에 명세가 먼저 확정되고 모든 코드는 명세의 인수 기준을 통과해야 완료로 인정한다.

| 순서 | 문서 | 역할 (SDD Layer) | 주요 식별자 |
| :---: | --- | --- | --- |
| 00 | [[00_SDD_INDEX]] | 마스터 인덱스 · Spec Governance · 출처 우선순위 · 문서 간 충돌 조정 | `GOV-*` |
| 01 | [[01_CONSTITUTION]] | 제품 헌법 · 12대 불변조건 · Non-Goals · 축소 기준 · 에이전트 실행 규칙 | `INV-01` ~ `INV-12` |
| 02 | [[02_REQUIREMENTS_SPEC]] | 기능/비기능 요구사항 · Given/When/Then 인수 기준 · Fixture A/B 명세 | `REQ-*`, `NFR-*`, `AC-*` |
| 03 | [[03_ARCHITECTURE_AND_DATA_SPEC]] | 시스템 아키텍처 · 공용 타입 · DB 11테이블 · 상태 머신 · 동시성 · AI 파이프라인 | `ARC-*`, `SM-*`, `TX-*` |
| 04 | [[04_API_MCP_AND_UI_SPEC]] | REST `/api/v1` · MCP `/api/mcp` · UI 경로/토큰/컴포넌트/문구 · `/demo` 3단계 | `API-*`, `MCP-*`, `UI-*` |
| 05 | [[05_IMPLEMENTATION_PLAN_AND_TASKS]] | `CG-01`~`CG-12` 태스크 DAG · 5인↔원격 4-Pane 매핑 · 현재 코드 갭 분석 | `CG-01` ~ `CG-12` |
| 06 | [[06_VERIFICATION_AND_EVAL_SPEC]] | 단위/통합/E2E/MCP 테스트 매트릭스 · 추적성 표 · 현장 3인 평가 · 릴리스 게이트 | `U01–U08`, `I01–I15`, `E2E-*` |

---

## 2. Spec Governance (출처 우선순위 및 충돌 해결)

문서 간 충돌이 발생할 때는 아래 우선순위로 해석하며, 해석을 바꿀 경우 반드시 사유를 기록한다.

1. **최우선 Ground Truth (행사·심사 규정)**: `참가자 가이드.pdf`(p.11, p.14–15), `1330 중간 체크.md`, 공식 루브릭(`https://web-three-steel-62.vercel.app/rubric`, `development.md` S8).
2. **제품 상태·데이터·API·불변조건 기준**: `CommonGround_Dev_Pack/docs/development.md` (v1.0).
3. **화면·토큰·컴포넌트·문구·접근성 기준**: `CommonGround_Dev_Pack/docs/design.md` (`TalkFile_CommonGround_Design.pdf`와 동일 내용).
4. **에이전트 협업·소유권·보고 규칙**: `CommonGround_Dev_Pack/docs/agent.md`, `docs/claude.md`, 워크스페이스 루트 `AGENTS.md`.
5. **보조 참고 (제안·팀 논의 맥락)**: `CommonGround_해커톤_제안서.pdf`, `1356 비교 정리.md`, `1403 PM 의견 정리.md`.

### 확인된 문서 간 주요 차이 및 SDD 조정 방침

| 쟁점 | `CommonGround_Dev_Pack` (정식 설계) | `1403 PM 의견` / 현재 원격 프로토타입 (`GDG_2026_Devfest_AFK`) | SDD 조정 방침 (`GOV`) |
| --- | --- | --- | --- |
| **저장소/영속성** | Supabase PostgreSQL 11테이블 + 서버 트랜잭션 (`INV-02`) | 현재 프로토타입은 `localStorage` + 메모리 API (외부 DB 없음) | **`GOV-01`**: 정식 SDD 기준은 Supabase PostgreSQL + 서버 트랜잭션. 단, Supabase 환경변수 미확보 시 *로컬/서버 영속 어댑터*(SQLite/파일 또는 명시적 메모리 데모 모드)로 동일 `Repository` 인터페이스를 유지하되 DB 영속성 여부를 발표에 정직히 구분한다. |
| **타겟 확장성 (`B`)** | 3–6인 개발팀·멀티 에이전트 API 규약 조율 집중 | PM 의견: 1~2인 빌더·비개발(기획/요금제)까지 확장 요청 | **`GOV-02`**: P0 핵심 3단계는 `CommonGround_Dev_Pack`의 `ContractDocument`(Fixture A `user.read`, Fixture B `amount` 단위 변경)를 100% 준수하고, 확장 시나리오(1~2인 빌더/정책 변경)는 **추가 프리셋(P1/선택)**으로 제공해 정밀도와 확장성을 양립한다. |
| **시각화(그래프)** | 표·목록 우선, 그래프는 P1/P2 (시간 부족 시 1순위 제외) | 현재 프로토타입은 SVG 의존성 그래프 포함 | **`GOV-03`**: 표·목록·근거 카드만으로 100% 완결되도록 P0를 보장하고, 그래프는 보조 시각화로만 유지한다(핵심 동작을 `canvas`/`div` 클릭에 숨기지 않음). |
| **AI 실패/폴백 & 수치** | AI 실패를 성공으로 감추지 않음(`INV-06`), 보정 없는 `%` 신뢰도 금지(`INV-07`) | 현재 프로토타입은 결정론적 폴백 및 추정 절감 수치 표시 | **`GOV-04`**: 실제 `GEMINI_API_KEY` 호출 실패 시 **“구조 검사만 완료 · AI 분석 실패”**를 명시 표시(성공 위장 금지). 미측정 생산성 수치는 “예시/미측정”과 실측값을 엄격히 분리한다. |
| **팀 인원 ↔ 원격 실행** | 5인 팀 (Lead, Frontend, AI, MCP, QA) | 원격 `pj-x99-pr9` 4-Pane (`Orchestrator`, `engine`, `ui`, `qa`) | **`GOV-05`**: `05_IMPLEMENTATION_PLAN_AND_TASKS.md`에서 5인 역할과 원격 4-Pane 소유권을 1:1 매핑하여 실행한다. |

---

## 3. SDD 핵심 개발 사이클 (Spec → Code → Verify)

```mermaid
flowchart LR
    S["1. Spec 확정<br/>01~04 문서 & 공용 타입"] --> T["2. Task 분해<br/>CG-01~CG-12 & 소유권"]
    T --> I["3. Scoped 구현<br/>Worktree / 역할별 브랜치"]
    I --> V["4. 자동 검증<br/>U01–U08 · I01–I15 · E2E · MCP"]
    V -->|실패| I
    V -->|통과| M["5. 통합 & 배포<br/>main 병합 · Vercel 배포 URL"]
    M --> E["6. 현장 평가<br/>외부 3인 실험 · 사실 기반 발표"]
```

---

## 4. 원본 자료 보존 안내

- `261205) 행사 당일/CommonGround_Dev_Pack/` 및 `TalkFile_CommonGround_Design.pdf`는 **원본 아카이브**로 유지한다.
- 실제 코드 저장소에 SDD 문서를 반영할 때는 `CommonGround_Dev_Pack/README.md`의 규칙에 따라 `docs/` 하위에 배치하고, 기존 `AGENTS.md` / `CLAUDE.md`와 충돌하지 않게 병합한다(대소문자만 다른 파일 동일 폴더 금지).

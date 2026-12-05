import type { ScenarioPreset } from "@/types/commonground";

/**
 * Additional scenario presets appended to SCENARIO_PRESETS (order of the
 * original presets is preserved). They cover non-developer PMs and
 * Shared Memory decision conflicts.
 */
export const EXTRA_SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "preset-pm-launch-pricing",
    badge: "PM·비개발 · 런칭/가격 정책",
    title: "런칭 1주 연기 & 얼리버드 가격 변경 (₩19,000 → ₩14,900)",
    authorAgentId: "agent-be",
    category: "product_policy",
    rationale:
      "PM 요청: 베타 피드백 반영을 위해 정식 런칭을 1주 미루고, 대기자 전환율을 높이기 위해 얼리버드 가격을 낮춘다.",
    beforeSpec: "정식 런칭 12/12 · 월 ₩19,000 단일 가격 · 얼리버드 할인 없음",
    afterSpec:
      "정식 런칭 12/19로 1주 연기 · 얼리버드 월 ₩14,900 (런칭 후 72시간 한정) · 가격표 화면과 결제 배너 문구 갱신 · 결제 금액 E2E 검증 시나리오 갱신",
    audience: "pm-non-dev",
    description: "코드를 모르는 PM의 정책 변경이 프론트·QA에만 전파되고 인증·DB는 안전하게 유지되는지 보여줍니다. 마케팅·CS 후속 작업도 함께 안내합니다.",
  },
  {
    id: "preset-db-uuid-conflict",
    badge: "공유 결정 충돌 · DB 마이그레이션",
    title: "사용자 PK를 UUID v4 → BIGINT 자동증가로 마이그레이션",
    authorAgentId: "agent-db",
    category: "shared_decision",
    rationale: "조인 성능과 인덱스 크기 절감을 위해 users.id를 BIGSERIAL 정수 PK로 바꾸자는 Database AI의 제안",
    beforeSpec: "users.id: UUID v4 (string) · JWT sub 클레임 = users.id · API 응답 id: string",
    afterSpec:
      "users.id: BIGSERIAL (number) · 외래키 user_id 컬럼 타입 동시 변경 · JWT sub 클레임 타입 변경 · API 응답 id: number · 프론트 User 타입 id 갱신",
    audience: "dev-team",
    description: "공유 메모리의 '사용자 식별자 표준(UUID v4)' 결정과 충돌하는 제안을 자동 감지해 Auth·Backend에 Breaking 경고를 보냅니다.",
  },
];

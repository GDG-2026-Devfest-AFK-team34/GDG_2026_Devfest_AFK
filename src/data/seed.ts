import type { Agent, Contract, ScenarioPreset, SharedDecision, Task } from "@/types/commonground";
import { EXTRA_SCENARIO_PRESETS } from "./presets";

export const INITIAL_AGENTS: Agent[] = [
  {
    id: "agent-fe",
    name: "Frontend AI",
    role: "frontend",
    owner: "개발자 A (UI/UX)",
    status: "active",
    subscribedPaths: ["src/components/profile", "src/app/pricing", "src/types/user.ts"],
    keywords: ["프로필", "ui", "화면", "name", "fullname", "컴포넌트", "요금제", "pro", "결제", "배너"],
  },
  {
    id: "agent-be",
    name: "Backend AI",
    role: "backend",
    owner: "개발자 B (API/로직)",
    status: "active",
    subscribedPaths: ["src/app/api/users", "src/services/billing"],
    keywords: ["api", "응답", "엔드포인트", "user", "billing", "pro", "권한"],
  },
  {
    id: "agent-db",
    name: "Database AI",
    role: "database",
    owner: "개발자 C (스키마)",
    status: "idle",
    subscribedPaths: ["prisma/schema.prisma", "supabase/migrations"],
    keywords: ["테이블", "컬럼", "마이그레이션", "스키마", "인덱스", "구독", "plan_tier"],
  },
  {
    id: "agent-auth",
    name: "Auth AI",
    role: "auth",
    owner: "개발자 D (인증/보안)",
    status: "idle",
    subscribedPaths: ["src/lib/jwt.ts", "src/middleware.ts"],
    keywords: ["jwt", "토큰", "세션", "로그인", "oauth", "권한", "rbac", "pro"],
  },
  {
    id: "agent-test",
    name: "Testing AI",
    role: "testing",
    owner: "개발자 E (QA/배포)",
    status: "verifying",
    subscribedPaths: ["tests/e2e/user.spec.ts", "tests/api/contract.test.ts"],
    keywords: ["테스트", "검증", "api", "응답", "name", "fullname", "e2e", "요금제", "권한"],
  },
];

export const INITIAL_TASKS: Task[] = [
  {
    id: "task-fe-profile",
    title: "사용자 프로필 카드 & 대시보드 UI",
    agentId: "agent-fe",
    module: "ProfileCard / PricingBanner",
    dependencies: ["contract-user-api"],
    status: "in_progress",
    keywords: ["name", "fullname", "프로필", "사용자", "요금제", "pro"],
  },
  {
    id: "task-be-user",
    title: "User API v2 및 비즈니스 서비스",
    agentId: "agent-be",
    module: "services/userService",
    dependencies: ["contract-user-api"],
    status: "in_progress",
    keywords: ["api", "응답", "요금제"],
  },
  {
    id: "task-db-schema",
    title: "사용자·구독 테이블 스키마 관리",
    agentId: "agent-db",
    module: "users / subscriptions",
    dependencies: [],
    status: "ready",
    keywords: ["컬럼", "테이블", "마이그레이션", "plan_tier"],
  },
  {
    id: "task-auth-jwt",
    title: "JWT 토큰 검증 및 미들웨어",
    agentId: "agent-auth",
    module: "auth/middleware",
    dependencies: [],
    status: "ready",
    keywords: ["jwt", "세션", "권한", "rbac"],
  },
  {
    id: "task-test-e2e",
    title: "API 계약 및 Playwright E2E 검증",
    agentId: "agent-test",
    module: "tests/contract.spec.ts",
    dependencies: ["contract-user-api"],
    status: "in_progress",
    keywords: ["name", "fullname", "응답", "테스트", "검증", "권한"],
  },
];

export const INITIAL_SHARED_DECISIONS: SharedDecision[] = [
  {
    id: "dec-1",
    version: 2,
    title: "API 응답 네이밍 규칙",
    rule: "모든 REST/JSON API 응답 필드는 camelCase를 사용한다.",
    rationale: "TypeScript 프론트엔드 타입과 1:1 매핑하여 직렬화 변환 비용 제거",
    author: "Backend AI",
    affectedRoles: ["frontend", "backend", "testing"],
    tags: ["API", "Convention"],
    updatedAt: "2026-12-05T13:10:00Z",
  },
  {
    id: "dec-2",
    version: 1,
    title: "사용자 식별자 표준",
    rule: "내부/외부 사용자 식별자는 UUID v4 문자열을 표준으로 사용한다.",
    rationale: "인증 토큰(JWT)과 DB PK 간 타입 불일치 방지",
    author: "Auth AI",
    affectedRoles: ["backend", "database", "auth"],
    tags: ["Auth", "Database"],
    updatedAt: "2026-12-05T12:50:00Z",
  },
  {
    id: "dec-3",
    version: 1,
    title: "비즈니스 로직 계층 분리",
    rule: "모든 도메인 로직은 API Route가 아닌 services 계층에 둔다.",
    rationale: "1~2인 빌더 및 AI 에이전트가 독립적으로 테스트·재사용할 수 있도록 유지",
    author: "Lead Architect",
    affectedRoles: ["backend", "testing"],
    tags: ["Architecture"],
    updatedAt: "2026-12-05T12:40:00Z",
  },
];

export const INITIAL_CONTRACTS: Contract[] = [
  {
    id: "contract-user-api",
    name: "GET /api/users/:id (User Profile API)",
    version: "v1 → v2",
    ownerAgentId: "agent-be",
    consumerAgentIds: ["agent-fe", "agent-test"],
    schemaBefore: JSON.stringify(
      {
        id: "550e8400-e29b-41d4-a716-446655440000",
        name: "John",
      },
      null,
      2
    ),
    schemaAfter: JSON.stringify(
      {
        id: "550e8400-e29b-41d4-a716-446655440000",
        fullName: "John",
      },
      null,
      2
    ),
    fields: ["id", "fullName"],
  },
];

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "preset-user-api",
    badge: "대표 시나리오 · API 계약",
    title: "User API 응답 필드 변경 (user.name → user.fullName)",
    authorAgentId: "agent-be",
    category: "api_contract",
    rationale: "이름 필드의 의미를 명확히 하여 닉네임/성명 혼용 버그를 방지한다.",
    targetContractId: "contract-user-api",
    audience: "dev-team",
    description: "API 응답 필드 rename이 계약 소비자(Frontend·Testing)에게 Breaking으로 전파되는 대표 시나리오",
    beforeSpec: JSON.stringify(
      {
        id: "550e8400-e29b-41d4-a716-446655440000",
        name: "John",
      },
      null,
      2
    ),
    afterSpec: JSON.stringify(
      {
        id: "550e8400-e29b-41d4-a716-446655440000",
        fullName: "John",
      },
      null,
      2
    ),
  },
  {
    id: "preset-solo-pricing",
    badge: "1–2인 빌더 · 요금제·권한 정책",
    title: "Free → Pro 요금제 권한 분리 (plan_tier 컬럼 + RBAC)",
    authorAgentId: "agent-be",
    category: "product_policy",
    rationale: "무료 사용자와 Pro 유료 사용자 기능을 분리해 수익화·권한 제어를 적용한다.",
    beforeSpec: "모든 로그인 사용자에게 전체 AI 분석 기능 무제한 제공",
    afterSpec: "plan_tier(free/pro) DB 컬럼 추가, Auth RBAC 권한 검사 및 UI Pro 배너 분기, E2E 권한 테스트 추가",
    audience: "solo-builder",
    description: "1–2인 빌더가 Free→Pro 수익화를 도입할 때 DB·Auth·UI·테스트에 필요한 수정을 한 번에 체크리스트로 받습니다.",
  },
  {
    id: "preset-auth-migration",
    badge: "보안 · 미들웨어 변경",
    title: "JWT 세션 만료 정책 및 토큰 갱신 추가",
    authorAgentId: "agent-auth",
    category: "shared_decision",
    rationale: "보안 강화를 위해 액세스 토큰 유효기간을 15분으로 단축하고 리프레시 흐름을 추가한다.",
    beforeSpec: "단일 JWT 토큰 (7일 만료, 갱신 엔드포인트 없음)",
    afterSpec: "15분 액세스 JWT + 리프레시 토큰 검증, Frontend 자동 재요청 및 E2E 세션 테스트 필요",
    audience: "dev-team",
    description: "보안 정책 변경이 프론트 재요청 로직과 E2E 세션 테스트까지 전파되는지 보여줍니다.",
  },
  ...EXTRA_SCENARIO_PRESETS,
];

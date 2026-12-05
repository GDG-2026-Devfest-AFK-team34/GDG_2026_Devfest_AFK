/**
 * 개발용 fixture — design.md 19장 Fixture A/B를 옮긴 합성 예시 데이터.
 * 실제 저장소 검사 결과가 아니다. 모든 코드 조각은 예시다.
 */
import type { ContractDocument, DecisionBrief, IntentBody, IntentImportance, IntentType, TaskSnapshot } from "../types";
import { POST_BRIEF, POST_HANDSHAKES, POST_HINTS, POST_INTENT_ID, POST_TASKS, postDeleteV1, postDeleteV2, type FixtureHandshake } from "./scenario-post";

export interface FixtureAgent {
  id: string;
  displayName: string;
  scope: string;
}

export interface FixtureContract {
  id: string;
  type: IntentType;
  importance: IntentImportance;
  key: string;
  name: string;
  body: IntentBody;
}

export interface Scenario {
  key: string;
  label: string;
  contractId: string;
  title: string;
  proposedBody: IntentBody;
  reason: string;
  /** fixture가 재현하는 다음 행동·에이전트 응답 (실제 AI·에이전트 아님) */
  hints?: Record<string, string[]>;
  handshakes?: Record<string, FixtureHandshake>;
  /** 결정 카드 예시 (실제 AI 요약이 아님) */
  brief?: Omit<DecisionBrief, "engine">;
}

export const AGENTS: FixtureAgent[] = [
  { id: "agent-frontend", displayName: "Frontend", scope: "프로필·주문·게시글 화면" },
  { id: "agent-backend", displayName: "Backend", scope: "사용자·게시글 API" },
  { id: "agent-testing", displayName: "Testing", scope: "API 동작 검사" },
  { id: "agent-auth", displayName: "Auth", scope: "세션 확인" },
  { id: "agent-export", displayName: "Export", scope: "CSV 내보내기" },
];

const userRead: ContractDocument = {
  contractKey: "user.read",
  method: "GET",
  path: "/api/users/{id}",
  description: "사용자 프로필 조회",
  responseSchema: {
    type: "object",
    properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } },
    required: ["id", "name"],
    additionalProperties: false,
  },
};

const orderRead: ContractDocument = {
  contractKey: "order.read",
  method: "GET",
  path: "/api/orders/{id}",
  description: "amount는 원 단위",
  responseSchema: {
    type: "object",
    properties: { id: { type: "string", format: "uuid" }, amount: { type: "number" } },
    required: ["id", "amount"],
    additionalProperties: false,
  },
};

export const CONTRACTS: FixtureContract[] = [
  { id: POST_INTENT_ID, type: "REQUIREMENT", importance: "CORE", key: "policy.post.delete", name: "게시글 삭제 권한", body: postDeleteV1 },
  { id: "contract-user-read", type: "API_CONTRACT", importance: "MINOR", key: "user.read", name: "User 조회 API", body: userRead },
  { id: "contract-order-read", type: "API_CONTRACT", importance: "MINOR", key: "order.read", name: "Order 조회 API", body: orderRead },
];

const cap = "2026-12-05T05:00:00.000Z";
const snip = (id: string, path: string, text: string) => ({ id, path, text, sha256: "", capturedAt: cap });

export const TASKS: TaskSnapshot[] = [
  ...POST_TASKS,
  {
    id: "task-profile", ownerAgentId: "agent-frontend", title: "프로필 표시", revision: 1,
    description: "사용자 이름을 프로필 카드 제목으로 표시", referencesDeclared: true,
    contractRefs: [{ contractId: "contract-user-read", role: "consumer", selectors: ["/responseSchema/properties/name"] }],
    snippets: [snip("profile-view", "src/features/profile/ProfileCard.tsx", "export function ProfileCard({ user }) {\n  const label = user.name;\n  return <h2>{label}</h2>;\n}")],
  },
  {
    id: "task-user-response", ownerAgentId: "agent-backend", title: "사용자 응답 생성", revision: 1,
    description: "user.read 응답 본문을 만든다", referencesDeclared: true,
    contractRefs: [{ contractId: "contract-user-read", role: "producer", selectors: ["/responseSchema"] }],
    snippets: [snip("user-read-handler", "src/server/users/read.ts", "export function toUserResponse(user) {\n  return { id: user.id, name: user.name };\n}")],
  },
  {
    id: "task-response-test", ownerAgentId: "agent-testing", title: "응답 검사", revision: 1,
    description: "user.read 응답 필드를 검사하는 테스트", referencesDeclared: true,
    contractRefs: [{ contractId: "contract-user-read", role: "consumer", selectors: ["/responseSchema/properties"] }],
    snippets: [snip("user-read-test", "tests/user-read.test.ts", "const body = await getUser(id);\nexpect(body.name).toBeDefined();")],
  },
  {
    id: "task-session", ownerAgentId: "agent-auth", title: "세션 확인", revision: 1,
    description: "auth.session과 session.userId만 사용", referencesDeclared: true,
    contractRefs: [{ contractId: "auth.session", role: "consumer", selectors: ["/userId"] }],
    snippets: [snip("session-guard", "src/server/auth/guard.ts", "const uid = session.userId;\nif (!uid) throw new Unauthorized();")],
  },
  {
    id: "task-export", ownerAgentId: "agent-export", title: "CSV 내보내기", revision: 1,
    description: "사용자·주문 목록을 CSV로 내보낸다", referencesDeclared: false,
    contractRefs: [], snippets: [],
  },
  {
    id: "task-order-display", ownerAgentId: "agent-frontend", title: "주문 금액 표시", revision: 1,
    description: "금액에 원을 붙여 화면에 표시", referencesDeclared: true,
    contractRefs: [{ contractId: "contract-order-read", role: "consumer", selectors: ["/responseSchema/properties/amount"] }],
    snippets: [snip("order-amount", "src/features/order/OrderTotal.tsx", "const display = body.amount + \"원\";")],
  },
];

export const SCENARIOS: Scenario[] = [
  {
    key: "post-delete-permission",
    label: "요구사항 · 게시글 삭제 권한 제한",
    contractId: POST_INTENT_ID,
    title: "게시글 삭제 권한 제한",
    proposedBody: postDeleteV2,
    reason: "권한 없는 삭제를 막기 위해",
    hints: POST_HINTS,
    handshakes: POST_HANDSHAKES,
    brief: POST_BRIEF,
  },
  {
    key: "user-avatar-optional",
    label: "user.read · 선택 필드 avatarUrl 추가 (일반 · 자동)",
    contractId: "contract-user-read",
    title: "사용자 프로필 이미지 필드 추가",
    proposedBody: {
      ...userRead,
      responseSchema: {
        type: "object",
        properties: { id: { type: "string", format: "uuid" }, name: { type: "string" }, avatarUrl: { type: "string" } },
        required: ["id", "name"],
        additionalProperties: false,
      },
    },
    reason: "프로필 이미지를 보여 줄 수 있도록 선택 필드 avatarUrl을 추가한다. 기존 필드는 그대로 둔다.",
  },
  {
    key: "user-fullname",
    label: "user.read · name → fullName (깨지는 변경 → 핵심 상향)",
    contractId: "contract-user-read",
    title: "사용자 이름 필드 변경",
    proposedBody: {
      ...userRead,
      responseSchema: {
        type: "object",
        properties: { id: { type: "string", format: "uuid" }, fullName: { type: "string" } },
        required: ["id", "fullName"],
        additionalProperties: false,
      },
    },
    reason: "user.read 응답의 name을 fullName으로 바꾸고 기존 name은 제거한다.",
  },
  {
    key: "order-amount-unit",
    label: "order.read · amount 단위 원 → 천 원 (금액 → 핵심 상향)",
    contractId: "contract-order-read",
    title: "주문 금액 단위 변경",
    proposedBody: { ...orderRead, description: "amount는 천 원 단위" },
    reason: "amount의 단위를 원에서 천 원으로 변경한다.",
  },
];

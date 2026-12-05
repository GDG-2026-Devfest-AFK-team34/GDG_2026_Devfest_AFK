import { sha256 } from "./input";
import type { AnalysisInput, ContractDocument, TaskSnapshot } from "./types";

// Synthetic SDD examples. Paths and snippets represent fixture data.
const users: ContractDocument = {
  contractKey: "user.read", method: "GET", path: "/users/{id}", description: "사용자 프로필",
  responseSchema: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } },
    required: ["id", "name"] },
};

const payment: ContractDocument = {
  contractKey: "payment.read", method: "GET", path: "/payment/{id}", description: "결제 조회",
  responseSchema: { type: "object", properties: { amount: { type: "number", description: "결제 금액 (원)" } },
    required: ["amount"] },
};

function task(id: string, contractId?: string, selector?: string, code?: string): TaskSnapshot {
  return {
    id, ownerAgentId: id, title: id, description: "", revision: 1, referencesDeclared: !!contractId,
    contractRefs: contractId ? [{ contractId, role: id === "Backend" ? "producer" : "consumer",
      selectors: selector ? [selector] : [] }] : [],
    snippets: code ? [{ id: `source-${id}`, path: `fixture/${id}.ts`, text: code, sha256: sha256(code),
      capturedAt: "2026-12-05T00:00:00Z" }] : [],
  };
}

const name = "/responseSchema/properties/name";

export const fixtureA = {
  contractId: "user.read", proposalRevision: 1, projectContextRevision: 1, baseVersionId: "users-v1",
  active: users,
  proposed: { ...users, responseSchema: { type: "object",
    properties: { id: { type: "string" }, fullName: { type: "string" } }, required: ["id", "fullName"] } },
  reason: "사용자 프로필의 name을 fullName으로 변경합니다.",
  tasks: [
    task("Frontend", "user.read", name, "const label = user.name;\nrender(label);"),
    task("Backend", "user.read", name, "return { id: user.id, name: user.name };"),
    task("Testing", "user.read", name, "expect(body.name).toBe('Ada');"),
    task("Auth", "auth.session", undefined, "return session.userId;"),
    task("Export"),
  ],
} satisfies AnalysisInput;

export const fixtureB = {
  contractId: "payment.read", proposalRevision: 1, projectContextRevision: 1, baseVersionId: "payment-v1",
  active: payment,
  proposed: { ...payment, responseSchema: { type: "object",
    properties: { amount: { type: "number", description: "결제 금액 (천 원)" } }, required: ["amount"] } },
  reason: "같은 number 필드 amount의 금액 단위를 원에서 천 원으로 변경합니다.",
  tasks: [task("Billing", "payment.read", "/responseSchema/properties/amount", 'return body.amount + "원";')],
} satisfies AnalysisInput;

import { ApiError, type ApproveInput, type CommonGroundClient, type ProposeInput } from "./client";
import type { ActivationReadiness, ChangeDetail, ChangeDTO, IntentBody, ProjectSnapshot, RecipientDTO } from "../types";

const BASE = (process.env.NEXT_PUBLIC_CG_API_BASE ?? "") + "/api/v1";

function idempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * 실제 REST 클라이언트 (development.md 10장).
 * 실패하면 ApiError를 던진다. fixture로 대체하지 않는다.
 */
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: "include",
      cache: "no-store",
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { "Idempotency-Key": idempotencyKey() } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    // 요청 중 네트워크 끊김: 성공·실패를 단정하지 않는다 (design.md 18장)
    throw new ApiError("NETWORK", "서버에 연결하지 못했습니다. 요청이 처리됐는지 확실하지 않으니 상태를 다시 조회하세요.", 0, true);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError("BAD_RESPONSE", "서버 응답을 해석하지 못했습니다.", res.status, true, text.slice(0, 200));
  }
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string; retryable?: boolean; details?: unknown } } | null)?.error;
    throw new ApiError(e?.code ?? `HTTP_${res.status}`, e?.message ?? `요청이 실패했습니다 (HTTP ${res.status}).`, res.status, e?.retryable ?? res.status >= 500, e?.details);
  }
  return (json as { data: T }).data;
}

export const httpClient: CommonGroundClient = {
  source: "api",
  createDemoProject: (scenarioKey) => call("POST", "/demo/session", { scenarioKey }),
  getSnapshot: (projectId) => call<ProjectSnapshot>("GET", `/projects/${encodeURIComponent(projectId)}/context`),
  getChange: (changeId) => call<ChangeDetail>("GET", `/changes/${encodeURIComponent(changeId)}`),
  propose: (input: ProposeInput) =>
    call<ChangeDTO>("POST", "/changes", {
      contractId: input.contractId,
      baseVersionId: input.baseVersionId,
      proposedBody: input.proposedBody,
      reason: input.reason,
      title: input.title,
    }),
  updateProposal: (changeId, expectedRevision, proposedBody: IntentBody, reason) =>
    call<ChangeDTO>("PATCH", `/changes/${encodeURIComponent(changeId)}`, { expectedRevision, proposedBody, reason }),
  analyze: (changeId, expectedRevision) => call<ChangeDetail>("POST", `/changes/${encodeURIComponent(changeId)}/analyze`, { expectedRevision }),
  approve: (input: ApproveInput) =>
    call<ChangeDetail>("POST", `/changes/${encodeURIComponent(input.changeId)}/approve`, {
      expectedRevision: input.expectedRevision,
      analysisId: input.analysisId,
      recipientPlan: input.recipientPlan,
      excludedFindings: input.excludedFindings,
    }),
  reject: (changeId, expectedRevision, reason) => call<ChangeDetail>("POST", `/changes/${encodeURIComponent(changeId)}/reject`, { expectedRevision, reason }),
  activate: (changeId, expectedRevision) => call<ChangeDetail>("POST", `/changes/${encodeURIComponent(changeId)}/activate`, { expectedRevision }),
  getActivationReadiness: (changeId) => call<ActivationReadiness>("GET", `/changes/${encodeURIComponent(changeId)}/activation-readiness`),
  confirm: (recipientId, expectedRevision, reportHash, note) =>
    call<RecipientDTO>("POST", `/recipients/${encodeURIComponent(recipientId)}/confirm`, { expectedRevision, reportHash, note }),
  requestChanges: (recipientId, expectedRevision, reason) =>
    call<RecipientDTO>("POST", `/recipients/${encodeURIComponent(recipientId)}/request-changes`, { expectedRevision, reason }),
  // 백엔드 미정 엔드포인트 (HANDOFF.md 참고). 자동 정책 실행은 서버가 담당한다.
  setApprovalPolicy: (projectId, approvalPolicy) => call<void>("PATCH", `/projects/${encodeURIComponent(projectId)}/settings`, { approvalPolicy }),
  /** 가정한 엔드포인트: PATCH /intents/:id {importance} (owner 전용, 백엔드 확정 필요) */
  setIntentImportance: (_projectId, intentId, importance) => call<void>("PATCH", `/intents/${encodeURIComponent(intentId)}`, { importance }),
  resolveHandshake: (recipientId, expectedRevision, note) =>
    call<RecipientDTO>("POST", `/recipients/${encodeURIComponent(recipientId)}/handshake/resolve`, { expectedRevision, note }),
};

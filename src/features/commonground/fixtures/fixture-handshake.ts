/**
 * 개발용 fixture — 버전별 확인(Context Ack)과 Semantic Handshake 재현.
 * 브라우저 예시 응답은 source "browser_simulated"로 기록해 외부 에이전트(MCP) 활동과 구분한다.
 * 확인·이해 일치 판단은 활성화나 담당자 확인을 자동으로 만들지 않는다.
 */
import { ApiError } from "../client/client";
import { isRequirement } from "../intent";
import type { HandshakeDTO, RecipientDTO } from "../types";
import { addedWords, checkAlignment } from "./fixture-requirement";
import { addEvent, changeOf, newId, now, recipientOf, type FixtureProject } from "./fixture-store";
import { SCENARIOS } from "./scenarios";

/** 승인된 후보 버전 번호 */
export function targetVersion(p: FixtureProject, r: RecipientDTO): number {
  const c = changeOf(p, r.changeId);
  const intent = p.snapshot.contracts.find((x) => x.id === c.contractId);
  return intent?.versions.find((v) => v.id === c.approvedVersionId)?.version ?? 0;
}

/** 명시적·버전별 확인 기록. 조회만으로는 호출되지 않는다. */
export function recordAck(p: FixtureProject, r: RecipientDTO, version: number) {
  const c = changeOf(p, r.changeId);
  p.snapshot.acknowledgements = [...(p.snapshot.acknowledgements ?? []), { agentId: r.agentId, intentId: c.contractId, acknowledgedVersion: version, acknowledgedAt: now(), source: "browser_simulated" }];
  r.acknowledgedVersion = version;
}

/** 변경의 핵심: 요구사항은 새로 추가된 단어, 계약은 바뀐 필드 이름 */
function keyPoints(p: FixtureProject, r: RecipientDTO): string[] {
  const c = changeOf(p, r.changeId);
  const intent = p.snapshot.contracts.find((x) => x.id === c.contractId);
  const base = intent?.versions.find((v) => v.id === c.baseVersionId)?.body;
  if (isRequirement(base) && isRequirement(c.proposedBody)) return addedWords(base.statement, c.proposedBody.statement);
  const analysis = p.analyses.find((a) => a.id === c.latestAnalysisId);
  const fields = (analysis?.diff ?? []).map((d) => d.path.split("/").pop() ?? "").filter((x) => x && !/^\d+$/.test(x) && x !== "properties");
  return Array.from(new Set(fields)).slice(0, 3);
}

export function simulateHandshake(p: FixtureProject, recipientId: string): RecipientDTO {
  const r = recipientOf(p, recipientId);
  const c = changeOf(p, r.changeId);
  if (c.status !== "approved") throw new ApiError("INVALID_STATE", "승인된 변경에서만 이해 내용을 제출할 수 있습니다.", 409, false);
  if (r.status === "pending") throw new ApiError("INVALID_STATE", "먼저 이 버전을 수신 확인해야 합니다.", 409, false);
  const scenario = SCENARIOS.find((s) => s.contractId === c.contractId);
  const taskId = r.taskIds[0];
  const preset = taskId ? scenario?.handshakes?.[taskId] : undefined;
  const analysis = p.analyses.find((a) => a.id === c.latestAnalysisId);
  const finding = analysis?.findings.find((f) => f.taskId === taskId);
  // 사람이 답한 뒤 다시 제출하는 경우: 답변을 반영한 수정 이해 내용 (예시)
  const prev = r.handshake;
  const revised = !!prev?.humanResolution;
  const statement = isRequirement(c.proposedBody) ? c.proposedBody.statement : c.reason;
  const understood = revised ? `${statement} 사람의 답변(${prev!.humanResolution!.note})을 반영해 이해를 수정했습니다.` : preset?.understood ?? `${c.reason} — 이 변경을 반영해야 한다고 이해했습니다 (예시).`;
  const planned = revised ? [...(finding?.suggestedActions ?? prev!.plannedChanges)] : preset?.planned ?? finding?.suggestedActions ?? [];
  const hs: HandshakeDTO = {
    id: newId("hs"), changeId: c.id, recipientId: r.id, agentId: r.agentId, targetVersion: targetVersion(p, r),
    understoodIntent: understood, affectedTasks: r.taskIds, plannedChanges: planned, concerns: revised ? [] : preset?.concerns ?? [],
    responseStatus: revised ? "ACCEPTED" : preset?.status ?? "ACCEPTED", submittedAt: now(), source: "browser_simulated",
    alignment: checkAlignment(keyPoints(p, r), understood), humanResolution: null,
  };
  Object.assign(r, { handshake: hs, revision: r.revision + 1 });
  const agent = p.snapshot.agents.find((a) => a.id === r.agentId);
  if (agent) agent.lastExplicitActivityAt = now();
  addEvent(p, { actor: agent?.displayName ?? r.agentId, action: revised ? "예시 응답 재현 · 답변 반영해 이해 내용 다시 제출" : "예시 응답 재현 · 이해 내용과 적용 계획 제출", target: r.id, result: `${hs.responseStatus} · 참고 판정 ${hs.alignment?.verdict}`, simulated: true });
  return r;
}

/** 사람이 확인 요청·이의를 검토하고 답을 남긴다 (담당자 확인과 별개) */
export function resolveHandshake(p: FixtureProject, recipientId: string, expectedRevision: number, note: string): RecipientDTO {
  const r = recipientOf(p, recipientId);
  if (r.revision !== expectedRevision) throw new ApiError("REVISION_CONFLICT", "다른 곳에서 먼저 수정되었습니다. 최신 상태를 조회하세요.", 409, true);
  if (!r.handshake) throw new ApiError("INVALID_STATE", "제출된 이해 내용이 없습니다.", 409, false);
  r.handshake = { ...r.handshake, humanResolution: { note, resolvedAt: now() } };
  r.revision += 1;
  addEvent(p, { actor: "소유자", action: "이해 내용 검토 답변", target: r.id, result: note, simulated: false });
  return r;
}

export { handshakeNeedsHuman as needsHuman } from "../intent";

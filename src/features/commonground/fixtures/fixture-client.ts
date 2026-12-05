/**
 * 개발용 fixture 클라이언트 — development.md 8장의 상태 전이 규칙을 브라우저에서 재현한다.
 * 백엔드 연결 전 화면 개발·사용성 테스트용이다. 실제 API 실패를 대신하지 않는다.
 */
import { ApiError, type CommonGroundClient } from "../client/client";
import type { ActivationReadiness, ChangeDetail, ChangeDTO, RecipientDTO } from "../types";
import { RECIPIENT_STATUS } from "../labels";
import { isRequirement } from "../intent";
import { analyzeFixture, fixtureHash } from "./fixture-analysis";
import { needsHuman, recordAck, resolveHandshake, simulateHandshake, targetVersion } from "./fixture-handshake";
import { analyzeRequirement } from "./fixture-requirement";
import { buildBrief } from "./fixture-brief";
import { assessImportance } from "./fixture-importance";
import { SCENARIOS } from "./scenarios";
import { addEvent, changeOf, createProject, findByChange, findByRecipient, getProject, mutate, newId, now, recipientOf, type FixtureProject } from "./fixture-store";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const notFound = (what: string) => new ApiError("NOT_FOUND", `${what}을(를) 찾을 수 없습니다.`, 404, false);
const state = (msg: string) => new ApiError("INVALID_STATE", msg, 409, false);

function checkRev(actual: number, expected: number) {
  if (actual !== expected) throw new ApiError("REVISION_CONFLICT", "다른 곳에서 먼저 수정되었습니다. 최신 상태를 조회한 뒤 다시 검토하세요.", 409, true);
}

function detail(p: FixtureProject, changeId: string): ChangeDetail {
  const change = changeOf(p, changeId);
  return {
    change,
    analysis: p.analyses.find((a) => a.id === change.latestAnalysisId) ?? null,
    recipients: p.snapshot.recipients.filter((r) => r.changeId === changeId),
    events: p.events.filter((e) => e.target === changeId || p.snapshot.recipients.some((r) => r.changeId === changeId && e.target === r.id)).slice().reverse(),
  };
}

function readiness(p: FixtureProject, change: ChangeDTO): ActivationReadiness {
  const blockers: string[] = [];
  if (change.status !== "approved") blockers.push(`변경 상태가 승인됨이 아닙니다 (현재: ${change.status}).`);
  const contract = p.snapshot.contracts.find((c) => c.id === change.contractId);
  if (contract && contract.activeVersionId !== change.baseVersionId) blockers.push("기준 계약이 변경되었습니다. 새 기준으로 다시 제안하세요.");
  for (const r of p.snapshot.recipients.filter((x) => x.changeId === change.id && x.required)) {
    const name = p.snapshot.agents.find((a) => a.id === r.agentId)?.displayName ?? r.agentId;
    if (r.status === "blocked") blockers.push(`${name}: 차단됨 (${r.blockedReason ?? "사유 없음"})`);
    else if (needsHuman(r.handshake)) blockers.push(`${name}: 이해 내용에 대한 사람의 답변 필요`);
    else if (!r.latestReport) blockers.push(`${name}: 결과 보고 없음 (${RECIPIENT_STATUS[r.status].label})`);
    else if (r.status !== "confirmed" || r.confirmedReportHash !== r.latestReport.reportHash) blockers.push(`${name}: 보고에 대한 담당자 확인 없음`);
  }
  return { ready: blockers.length === 0, blockers };
}

function project(id: string) {
  const p = getProject(id);
  if (!p) throw notFound("프로젝트");
  return p;
}
const byChange = (id: string) => findByChange(id) ?? (() => { throw notFound("변경"); })();
const byRecipient = (id: string) => findByRecipient(id) ?? (() => { throw notFound("수신자 항목"); })();

export const fixtureClient: CommonGroundClient = {
  source: "fixture",
  async createDemoProject() {
    await wait(250);
    return { projectId: createProject() };
  },
  async getSnapshot(projectId) {
    return project(projectId).snapshot;
  },
  async getChange(changeId) {
    return detail(byChange(changeId), changeId);
  },
  async propose(input) {
    return mutate(project(input.projectId), (p) => {
      const contract = p.snapshot.contracts.find((c) => c.id === input.contractId);
      if (!contract) throw notFound("계약");
      if (contract.activeVersionId !== input.baseVersionId) throw new ApiError("ACTIVE_VERSION_CHANGED", "기준 계약이 변경되었습니다.", 409, false);
      const c: ChangeDTO = {
        id: newId("change"), projectId: input.projectId, title: input.title, contractId: input.contractId,
        baseVersionId: input.baseVersionId, proposedBody: input.proposedBody, reason: input.reason, proposedBy: "owner",
        status: "draft", revision: 1, proposalRevision: 1, latestAnalysisId: null, approvedVersionId: null,
        createdAt: now(), approvedAt: null, activatedAt: null, decisionReason: null,
      };
      p.snapshot.changes.unshift(c);
      addEvent(p, { actor: "소유자", action: "변경 제안 작성", target: c.id, result: "초안", simulated: false });
      return c;
    });
  },
  async updateProposal(changeId, expectedRevision, body, reason) {
    return mutate(byChange(changeId), (p) => {
      const c = changeOf(p, changeId);
      if (c.status !== "draft" && c.status !== "analyzed") throw state("승인 이후에는 제안을 수정할 수 없습니다. 새 변경안을 만드세요.");
      checkRev(c.revision, expectedRevision);
      Object.assign(c, { proposedBody: body, reason, status: "draft", revision: c.revision + 1, proposalRevision: c.proposalRevision + 1 });
      const a = p.analyses.find((x) => x.id === c.latestAnalysisId);
      if (a && a.state === "succeeded") a.state = "stale";
      return c;
    });
  },
  async analyze(changeId, expectedRevision) {
    const p0 = byChange(changeId);
    const c0 = changeOf(p0, changeId);
    if (c0.status !== "draft" && c0.status !== "analyzed") throw state("이 상태에서는 분석할 수 없습니다.");
    checkRev(c0.revision, expectedRevision);
    await wait(1200); // 진행 상태 표시 확인용 지연
    return mutate(p0, (p) => {
      const c = changeOf(p, changeId);
      checkRev(c.revision, expectedRevision);
      const contract = p.snapshot.contracts.find((x) => x.id === c.contractId)!;
      const base = contract.versions.find((v) => v.id === c.baseVersionId)!;
      const hints = SCENARIOS.find((s) => s.contractId === c.contractId)?.hints;
      const result = isRequirement(base.body) && isRequirement(c.proposedBody)
        ? analyzeRequirement(c.contractId, base.body, c.proposedBody, p.snapshot.tasks, hints)
        : analyzeFixture(c.contractId, base.body as never, c.proposedBody as never, p.snapshot.tasks);
      const id = newId("analysis");
      const decisionBrief = buildBrief(c.contractId, c.title, c.proposedBody, result, p.snapshot.tasks);
      const importance = assessImportance(contract, base.body, c.proposedBody, result, p.snapshot.tasks);
      p.analyses.push({ id, changeId, state: "succeeded", proposalRevision: c.proposalRevision, engine: "fixture-rule", error: null, startedAt: now(), finishedAt: now(), decisionBrief, importance, ...result });
      Object.assign(c, { status: "analyzed", revision: c.revision + 1, latestAnalysisId: id });
      addEvent(p, { actor: "분석", action: "영향 분석 완료", target: c.id, result: result.summary, simulated: true });
      return detail(p, changeId);
    });
  },
  async approve(input) {
    return mutate(byChange(input.changeId), (p) => {
      const c = changeOf(p, input.changeId);
      if (c.status !== "analyzed") throw state("최신 분석이 있는 변경만 승인할 수 있습니다.");
      checkRev(c.revision, input.expectedRevision);
      const a = p.analyses.find((x) => x.id === input.analysisId);
      if (!a || a.id !== c.latestAnalysisId || a.state !== "succeeded" || a.proposalRevision !== c.proposalRevision) throw new ApiError("STALE_ANALYSIS", "분석 이후 입력이 바뀌었습니다. 다시 분석해 주세요.", 409, true);
      const needs = a.findings.filter((f) => f.verdict !== "no_evidence").map((f) => f.taskId);
      const covered = [...input.recipientPlan.flatMap((r) => r.taskIds), ...input.excludedFindings.map((e) => e.taskId)];
      const missing = needs.filter((t) => !covered.includes(t));
      if (missing.length) throw new ApiError("INVALID_INPUT", `수신 계획에 포함되거나 제외 사유가 필요한 작업이 있습니다: ${missing.join(", ")}`, 400, false);
      const contract = p.snapshot.contracts.find((x) => x.id === c.contractId)!;
      const vid = `${contract.id}-v${contract.versions.length + 1}`;
      contract.versions.push({ id: vid, contractId: contract.id, version: contract.versions.length + 1, body: c.proposedBody, authorId: c.proposedBy ?? "owner", createdAt: now(), createdByChangeId: c.id });
      const created: RecipientDTO[] = input.recipientPlan.map((r) => ({
        id: newId("item"), changeId: c.id, agentId: r.agentId, taskIds: r.taskIds, required: r.required, request: r.request,
        status: "pending", revision: 1, acknowledgedAt: null, latestReport: null, confirmedReportHash: null, confirmedAt: null,
        reviewNote: null, blockedReason: null, createdAt: now(),
      }));
      p.snapshot.recipients.push(...created);
      Object.assign(c, { status: "approved", revision: c.revision + 1, approvedVersionId: vid, approvedAt: now() });
      if (input.decidedBy === "auto_policy") c.decidedBy = "auto_policy";
      addEvent(p, { actor: input.decidedBy === "auto_policy" ? "자동 정책" : "소유자", action: "변경 승인", target: c.id, result: `수신함 항목 ${created.length}개 생성`, simulated: false });
      return detail(p, c.id);
    });
  },
  async reject(changeId, expectedRevision, reason) {
    return mutate(byChange(changeId), (p) => {
      const c = changeOf(p, changeId);
      if (c.status !== "analyzed") throw state("분석 완료 상태에서만 거절할 수 있습니다.");
      checkRev(c.revision, expectedRevision);
      Object.assign(c, { status: "rejected", revision: c.revision + 1, decisionReason: reason });
      addEvent(p, { actor: "소유자", action: "변경 거절", target: c.id, result: reason, simulated: false });
      return detail(p, changeId);
    });
  },
  async getActivationReadiness(changeId) {
    const p = byChange(changeId);
    return readiness(p, changeOf(p, changeId));
  },
  async setApprovalPolicy(projectId, policy) {
    mutate(project(projectId), (p) => { p.snapshot.project.approvalPolicy = policy; });
  },
  async setIntentImportance(projectId, intentId, importance) {
    mutate(project(projectId), (p) => {
      const c = p.snapshot.contracts.find((x) => x.id === intentId);
      if (!c) throw notFound("의도");
      c.importance = importance;
      addEvent(p, { actor: "owner", action: "의도 중요도 변경", target: intentId, result: importance === "CORE" ? "핵심 (사람 승인)" : "일반 (자동 진행)", simulated: false });
    });
  },
  async activate(changeId, expectedRevision, by) {
    return mutate(byChange(changeId), (p) => {
      const c = changeOf(p, changeId);
      checkRev(c.revision, expectedRevision);
      const r = readiness(p, c);
      if (!r.ready) throw new ApiError("RECIPIENTS_NOT_CONFIRMED", r.blockers.join(" / "), 409, false);
      const contract = p.snapshot.contracts.find((x) => x.id === c.contractId)!;
      contract.activeVersionId = c.approvedVersionId!;
      contract.lastActivatedAt = now();
      Object.assign(c, { status: "activated", revision: c.revision + 1, activatedAt: now(), activatedBy: by ?? "human" });
      p.snapshot.contextRevision += 1;
      addEvent(p, { actor: by === "auto_policy" ? "자동 정책" : "소유자", action: "계약 활성화", target: c.id, result: `적용 중 버전 → ${contract.activeVersionId}`, simulated: false });
      return detail(p, changeId);
    });
  },
  async confirm(recipientId, expectedRevision, reportHash, note, by) {
    return mutate(byRecipient(recipientId), (p) => {
      const r = recipientOf(p, recipientId);
      if (changeOf(p, r.changeId).status !== "approved") throw state("승인된 변경에서만 확인할 수 있습니다.");
      checkRev(r.revision, expectedRevision);
      if (r.status !== "reported" || r.latestReport?.reportHash !== reportHash) throw new ApiError("REVISION_CONFLICT", "최신 보고가 아닙니다. 보고를 다시 확인하세요.", 409, true);
      Object.assign(r, { status: "confirmed", revision: r.revision + 1, confirmedReportHash: reportHash, confirmedAt: now(), confirmedBy: by ?? "human", reviewNote: note || null });
      addEvent(p, { actor: by === "auto_policy" ? "자동 정책" : "담당자", action: "보고 확인", target: r.id, result: `report_hash ${reportHash} 확인`, simulated: false });
      return r;
    });
  },
  async requestChanges(recipientId, expectedRevision, reason) {
    return mutate(byRecipient(recipientId), (p) => {
      const r = recipientOf(p, recipientId);
      if (changeOf(p, r.changeId).status !== "approved") throw state("승인된 변경에서만 수정 요청할 수 있습니다.");
      checkRev(r.revision, expectedRevision);
      if (r.status !== "reported") throw state("결과 보고 상태에서만 수정 요청할 수 있습니다.");
      Object.assign(r, { status: "in_progress", revision: r.revision + 1, reviewNote: reason, confirmedReportHash: null, confirmedAt: null });
      addEvent(p, { actor: "담당자", action: "수정 요청", target: r.id, result: reason, simulated: false });
      return r;
    });
  },
  async simulateRespond(recipientId, action) {
    return mutate(byRecipient(recipientId), (p) => {
      const r = recipientOf(p, recipientId);
      if (changeOf(p, r.changeId).status !== "approved") throw state("승인된 변경에서만 응답할 수 있습니다.");
      const next = { acknowledge: ["pending", "acknowledged"], start: ["acknowledged", "in_progress"], block: ["in_progress", "blocked"], resume: ["blocked", "in_progress"] }[action];
      if (r.status !== next[0] && !(action === "block" && r.status === "acknowledged")) throw state(`현재 상태(${RECIPIENT_STATUS[r.status].label})에서는 이 응답을 할 수 없습니다.`);
      if (action === "acknowledge") recordAck(p, r, targetVersion(p, r));
      Object.assign(r, { status: next[1], revision: r.revision + 1, acknowledgedAt: r.acknowledgedAt ?? (action === "acknowledge" ? now() : null), blockedReason: action === "block" ? "확인 질문: 표시 형식 결정 필요 (예시)" : null });
      const agent = p.snapshot.agents.find((a) => a.id === r.agentId);
      if (agent) agent.lastExplicitActivityAt = now();
      addEvent(p, { actor: agent?.displayName ?? r.agentId, action: `예시 응답 재현 · ${action}`, target: r.id, result: next[1], simulated: true });
      return r;
    });
  },
  async resolveHandshake(recipientId, expectedRevision, note) {
    return mutate(byRecipient(recipientId), (p) => resolveHandshake(p, recipientId, expectedRevision, note));
  },
  async simulateHandshake(recipientId) {
    return mutate(byRecipient(recipientId), (p) => simulateHandshake(p, recipientId));
  },
  async simulateReport(recipientId) {
    return mutate(byRecipient(recipientId), (p) => {
      const r = recipientOf(p, recipientId);
      if (changeOf(p, r.changeId).status !== "approved") throw state("승인된 변경에서만 보고할 수 있습니다.");
      if (r.status !== "in_progress" && r.status !== "acknowledged") throw state("수신 확인 또는 대응 중 상태에서만 보고할 수 있습니다.");
      const task = p.snapshot.tasks.find((t) => r.taskIds.includes(t.id));
      const noRef = !task?.referencesDeclared;
      const summary = noRef ? "이 작업은 변경 대상 필드를 사용하지 않는다고 보고합니다 (예시)." : `${task?.title ?? "작업"} 코드를 후보 규약에 맞게 수정했다고 보고합니다 (예시).`;
      const report = { resolution: noRef ? "not_applicable" as const : "adapted" as const, summary, changedPaths: task?.snippets.map((s) => s.path) ?? [], limitations: ["예시 응답 재현 — 실제 코드 변경·테스트 실행 아님"], submittedAt: now(), simulated: true };
      const reportHash = fixtureHash(JSON.stringify(report) + r.revision);
      Object.assign(r, { status: "reported", revision: r.revision + 1, latestReport: { ...report, reportHash }, confirmedReportHash: null, confirmedAt: null });
      const agent = p.snapshot.agents.find((a) => a.id === r.agentId);
      if (agent) agent.lastExplicitActivityAt = now();
      addEvent(p, { actor: agent?.displayName ?? r.agentId, action: "예시 응답 재현 · 결과 보고", target: r.id, result: "담당자 확인 대기", simulated: true });
      return r;
    });
  },
};

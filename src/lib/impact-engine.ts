import type {
  Agent,
  AgentImpact,
  ChangeProposal,
  Contract,
  DecisionConflict,
  InboxItem,
  ProductivityMetrics,
  RiskLevel,
  SharedDecision,
  Task,
} from "@/types/commonground";
import { computeSpecDiffDeep, isStructuredSpec, type DiffChange } from "./engine/diff";
import { detectDecisionConflicts } from "./engine/decisions";
import { normalize } from "./engine/lexicon";
import { clamp, collectEvidence, inferContract, judgeImpact } from "./engine/scoring";
import {
  buildChecklist,
  buildSuggestedAction,
  buildSuggestedPatch,
  detectStakeholderNotes,
  type PatchContext,
} from "./engine/patches";

export type { DiffChange } from "./engine/diff";
export { detectDecisionConflicts } from "./engine/decisions";

export interface AnalyzeInput {
  id?: string;
  timestamp?: string;
  title: string;
  authorAgentId: string;
  category: ChangeProposal["category"];
  rationale: string;
  targetContractId?: string;
  beforeSpec: string;
  afterSpec: string;
  agents: Agent[];
  tasks: Task[];
  contracts: Contract[];
  decisions: SharedDecision[];
}

/** Structural JSON diff (nested dot paths) with natural-language fallback. */
export function computeSpecDiff(beforeSpec: string, afterSpec: string): DiffChange[] {
  return computeSpecDiffDeep(beforeSpec, afterSpec);
}

export function buildInboxItems(proposalId: string, title: string, impacts: AgentImpact[], now: string): InboxItem[] {
  return impacts
    .filter((imp) => imp.severity !== "safe")
    .map((imp, idx) => ({
      id: `inbox-${proposalId}-${idx}`,
      proposalId,
      targetAgentId: imp.agentId,
      targetAgentName: imp.agentName,
      role: imp.role,
      title: `[수정 요청] ${title}`,
      summary: imp.reason,
      actionChecklist: imp.checklist ?? [imp.suggestedAction, `${imp.agentName} 단위/통합 검증 실행 후 report_completion 보고`],
      status: "unread",
      updatedAt: now,
    }));
}

/** Overall risk + heuristic productivity metrics (C: visible time/message savings). */
export function summarizeRisk(impacts: AgentImpact[], conflicts: DecisionConflict[]) {
  const breaking = impacts.filter((i) => i.severity === "breaking").length;
  const moderate = impacts.filter((i) => i.severity === "moderate").length;
  const hard = conflicts.filter((c) => c.kind === "conflict").length;
  const riskLevel: RiskLevel = hard > 0 || breaking >= 3 ? "critical" : breaking > 0 ? "high" : moderate > 0 ? "medium" : "low";
  const riskRationale =
    `Breaking ${breaking} · Moderate ${moderate} · 결정 충돌 ${hard}` +
    (riskLevel === "critical" ? " — 승인 전 합의/수정 완료 필수" : riskLevel === "high" ? " — 소비자 수정 후 배포" : " — 통지 후 진행 가능");
  const scored = impacts.filter((i) => i.severity !== "safe" && typeof i.confidence === "number");
  const confidence = scored.length
    ? clamp(scored.reduce((s, i) => s + (i.confidence ?? 0), 0) / scored.length, 0, 100)
    : 90;
  const metrics: ProductivityMetrics = {
    breakingChangesCaught: breaking,
    agentsNotified: breaking + moderate,
    decisionConflicts: hard,
    coordinationMessagesSaved: breaking * 4 + moderate * 2 + hard * 3,
    minutesSaved: breaking * 35 + moderate * 12 + hard * 25,
  };
  return { riskLevel, riskRationale, confidence, metrics };
}

/**
 * Deterministic hybrid Impact Engine: contract consumer propagation, nested JSON
 * diffing, bilingual keyword matching and Shared Memory decision conflict checks.
 */
export function analyzeChangeImpact(input: AnalyzeInput): ChangeProposal {
  const now = input.timestamp ?? new Date().toISOString();
  const proposalId = input.id ?? `prop-${Date.now()}`;
  const diff = computeSpecDiffDeep(input.beforeSpec, input.afterSpec, input.title);
  const structured = isStructuredSpec(input.beforeSpec, input.afterSpec);
  const text = normalize(`${input.title} ${input.rationale} ${input.beforeSpec} ${input.afterSpec}`);
  const targetContract =
    input.contracts.find((c) => c.id === input.targetContractId) ?? inferContract(input.contracts, diff);
  const authorAgent = input.agents.find((a) => a.id === input.authorAgentId);
  const conflicts = detectDecisionConflicts(input.decisions, text, diff);
  const ctx: PatchContext = { title: input.title, text, diff };
  const diffSummary = diff.map((d) => d.detail);

  const impacts: AgentImpact[] = input.agents.map((agent) => {
    const agentTasks = input.tasks.filter((t) => t.agentId === agent.id);
    const common = { agentId: agent.id, agentName: agent.name, role: agent.role, analysisMode: "hybrid-deterministic" as const };
    if (agent.id === input.authorAgentId) {
      return {
        ...common,
        severity: "safe",
        reason: "변경 제안을 등록한 주체입니다. 스펙 및 변경 이유를 공유 메모리에 기록했습니다.",
        suggestedAction: "영향받는 에이전트의 수정 결과를 검토한 뒤 최종 승인을 요청하세요.",
        matchedSignals: ["변경 제안 작성자"],
        confidence: 99,
        riskRationale: "작성자 본인 — 수정 대상 아님",
      };
    }

    const ev = collectEvidence(agent, input.tasks, text, targetContract, conflicts);
    const judged = judgeImpact(agent, ev, diff, structured);
    if (judged.severity === "safe") {
      return {
        ...common,
        severity: "safe",
        reason: `${agent.name}의 현재 작업 범위(${agentTasks.map((t) => t.module).join(", ") || agent.role})는 이번 변경과 직접 의존성이 없습니다.`,
        suggestedAction: "별도 수정 없이 기존 작업을 계속 진행할 수 있습니다.",
        matchedSignals: ev.signals,
        confidence: judged.confidence,
        riskRationale: judged.riskRationale,
      };
    }

    const action = buildSuggestedAction(agent, ctx);
    const conflictNote = ev.conflicts.find((c) => c.kind === "conflict");
    return {
      ...common,
      severity: judged.severity,
      reason:
        `${diffSummary.join(", ") || "의도/스펙 수정"} 변경으로 인해 ${agent.name}의 담당 모듈(${agentTasks.map((t) => t.title).join(", ") || agent.role}) 수정이 필요합니다.` +
        (conflictNote ? ` ⚠ ${conflictNote.reason}` : ""),
      suggestedAction: action,
      matchedSignals: ev.signals,
      confidence: judged.confidence,
      riskRationale: judged.riskRationale,
      suggestedPatch: buildSuggestedPatch(agent, ctx),
      checklist: buildChecklist(agent, action),
    };
  });

  const summary = summarizeRisk(impacts, conflicts);
  return {
    id: proposalId,
    title: input.title,
    authorAgentId: input.authorAgentId,
    authorLabel: authorAgent?.name ?? "Unknown Agent",
    rationale: input.rationale,
    category: input.category,
    targetContractId: input.targetContractId ?? targetContract?.id,
    beforeSpec: input.beforeSpec,
    afterSpec: input.afterSpec,
    impacts,
    inboxItems: buildInboxItems(proposalId, input.title, impacts, now),
    approvalStatus: "pending",
    analysisMode: "hybrid-local",
    createdAt: now,
    engineMode: "hybrid-deterministic",
    diffSummary,
    decisionConflicts: conflicts,
    stakeholderNotes: detectStakeholderNotes(text),
    ...summary,
  };
}

export { analyzeChangeImpactWithAI } from "./gemini";

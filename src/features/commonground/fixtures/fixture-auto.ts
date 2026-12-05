/**
 * 개발용 fixture — 자동 진행 정책(approvalPolicy = "auto") 재현.
 * 팀 결정(2026-12-05): 매번 사람 2단계 승인은 병목이므로 자동 진행, 예외만 사람에게.
 *
 * 팀 결정(2026-12-05 오후): 핵심 기획 의도는 사람이 한 번 승인하고, 자잘한 의도는 AI가 알아서 진행.
 *
 * - 중요도 = ① 등록값(요구사항 CORE / API 계약 MINOR 기본) + ② 규칙 상향(권한·결제·개인정보, 수정 에이전트 3곳 이상, 깨지는 변경)
 * - 분석 성공 → 일반(MINOR) 의도면 영향 대상(연관 미발견 제외)에게 자동 승인·요청 등록.
 *   핵심(CORE) 의도면 멈추고 사람이 결정 카드를 보고 한 번 승인한다 (승인 후 단계는 다시 자동).
 * - 이해 내용 ALIGNED + 수락 + 결과 보고 → 자동 보고 확인
 * - 필수 보고가 모두 확인되면 → 자동 활성화
 * - 확인 요청·이의·오해 가능성·차단은 자동 진행을 멈추고 사람에게 넘긴다.
 * 모든 자동 처리는 decidedBy/confirmedBy/activatedBy = "auto_policy"로 기록한다.
 * 실제 서비스에서는 서버가 같은 정책을 실행한다 (클라이언트에서 정책을 우회하지 않음).
 */
import type { CommonGroundClient } from "../client/client";
import { effectiveImportance, handshakeNeedsHuman } from "../intent";
import type { ChangeDetail, ImpactFinding, RecipientDTO, RecipientPlanItem, TaskSnapshot } from "../types";

function autoPlan(findings: ImpactFinding[], tasks: TaskSnapshot[]): RecipientPlanItem[] {
  const byAgent = new Map<string, string[]>();
  for (const f of findings.filter((x) => x.verdict !== "no_evidence")) {
    const owner = tasks.find((t) => t.id === f.taskId)?.ownerAgentId;
    if (owner) byAgent.set(owner, [...(byAgent.get(owner) ?? []), f.taskId]);
  }
  return [...byAgent].map(([agentId, taskIds]) => ({
    agentId, taskIds, required: true,
    request: `${taskIds.map((id) => tasks.find((t) => t.id === id)?.title ?? id).join(", ")}: 바뀐 의도를 확인하고 이해 내용·적용 계획을 제출한 뒤 결과를 보고해 주세요.`,
  }));
}

export function withAutoPolicy(base: CommonGroundClient): CommonGroundClient {
  const isAuto = async (projectId: string) => (await base.getSnapshot(projectId)).project.approvalPolicy === "auto";

  /** 자동 후속 단계 실패는 앞서 저장된 결과를 가리지 않는다: 실패하면 사람 처리로 남긴다 */
  async function safely<T>(fallback: T, step: () => Promise<T>): Promise<T> {
    try { return await step(); } catch (e) { console.warn("자동 정책 단계를 건너뜀 (사람 처리로 남김)", e); return fallback; }
  }

  async function tryActivate(changeId: string): Promise<void> {
    await safely(undefined, async () => {
      const d = await base.getChange(changeId);
      if (d.change.status !== "approved" || !(await isAuto(d.change.projectId))) return;
      // 쓰기 직전에 준비 여부를 다시 확인한다 (서버도 activate에서 재검증)
      if ((await base.getActivationReadiness(changeId)).ready) await base.activate(changeId, d.change.revision, "auto_policy");
    });
  }

  async function tryConfirm(r: RecipientDTO): Promise<RecipientDTO> {
    return safely(r, () => confirmIfAligned(r));
  }

  async function confirmIfAligned(r: RecipientDTO): Promise<RecipientDTO> {
    const hs = r.handshake;
    const d = await base.getChange(r.changeId);
    if (!(await isAuto(d.change.projectId))) return r;
    const ok = r.status === "reported" && r.latestReport && hs && hs.responseStatus === "ACCEPTED" && hs.alignment?.verdict === "ALIGNED" && !handshakeNeedsHuman(hs);
    if (!ok) return r;
    const confirmed = await base.confirm(r.id, r.revision, r.latestReport!.reportHash, "자동 정책: 이해 일치(ALIGNED)·수락·결과 보고 확인", "auto_policy");
    await tryActivate(r.changeId);
    return confirmed;
  }

  return {
    ...base,
    async analyze(changeId, expectedRevision): Promise<ChangeDetail> {
      const d = await base.analyze(changeId, expectedRevision);
      if (d.analysis?.state !== "succeeded" || d.change.status !== "analyzed" || !(await isAuto(d.change.projectId))) return d;
      const analysis = d.analysis;
      return safely(d, async () => {
        const snap = await base.getSnapshot(d.change.projectId);
        // 실제 적용 중요도가 핵심이면 자동 승인하지 않는다: 사람 승인 1회 (결정 카드)
        // (등록된 중요도 + 규칙 상향. 판정을 알 수 없으면 등록값, 의도도 없으면 핵심으로 본다)
        const contract = snap.contracts.find((c) => c.id === d.change.contractId);
        if (!contract || effectiveImportance(analysis, contract) === "CORE") return d;
        const plan = autoPlan(analysis.findings, snap.tasks);
        if (plan.length === 0) return d; // 영향 대상이 없으면 자동 승인하지 않고 사람에게
        return base.approve({ changeId, analysisId: analysis.id, expectedRevision: d.change.revision, recipientPlan: plan, excludedFindings: [], decidedBy: "auto_policy" });
      });
    },
    async confirm(recipientId, expectedRevision, reportHash, note, by) {
      const r = await base.confirm(recipientId, expectedRevision, reportHash, note, by);
      await tryActivate(r.changeId);
      return r;
    },
    async resolveHandshake(recipientId, expectedRevision, note) {
      return tryConfirm(await base.resolveHandshake(recipientId, expectedRevision, note));
    },
    simulateHandshake: base.simulateHandshake && (async (id) => tryConfirm(await base.simulateHandshake!(id))),
    simulateReport: base.simulateReport && (async (id) => tryConfirm(await base.simulateReport!(id))),
  };
}

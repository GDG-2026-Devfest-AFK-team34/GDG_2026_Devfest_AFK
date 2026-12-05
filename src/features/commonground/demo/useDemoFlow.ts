"use client";

import { useMemo, useState } from "react";
import { getClient } from "../client";
import { SCENARIOS } from "../fixtures/scenarios";
import type { ApprovalPolicy, ChangeDetail, ChangeDTO, ProjectSnapshot } from "../types";
import { bodyToText, parseIntentText } from "../intent";
import { buildPlan, defaultPlan, type PlanRow } from "@/components/cg/RecipientPlanEditor";

type Busy = "load" | "analyze" | "approve" | null;

/** /demo 3단계 상태: 예시 불러오기 → 변경 영향 분석 → 검토한 대상에게 변경 요청 등록 */
export function useDemoFlow() {
  const client = getClient();
  const [scenarioKey, setScenarioKey] = useState(SCENARIOS[0].key);
  const [policy, setPolicy] = useState<ApprovalPolicy>("manual");
  const [snapshot, setSnapshot] = useState<ProjectSnapshot | null>(null);
  const [loadedContractId, setLoadedContractId] = useState<string | null>(null);
  const [proposedText, setProposedText] = useState("");
  const [reason, setReason] = useState("");
  const [change, setChange] = useState<ChangeDTO | null>(null);
  const [detail, setDetail] = useState<ChangeDetail | null>(null);
  const [approved, setApproved] = useState<ChangeDetail | null>(null);
  const [planRows, setPlanRows] = useState<PlanRow[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<{ step: Busy; err: unknown } | null>(null);

  const scenario = SCENARIOS.find((s) => s.key === scenarioKey) ?? SCENARIOS[0];
  const contract = snapshot?.contracts.find((c) => c.id === (loadedContractId ?? scenario.contractId)) ?? null;
  const activeVersion = contract?.versions.find((v) => v.id === contract.activeVersionId) ?? null;
  const analysis = detail?.analysis ?? null;

  /** 분석 이후 입력이 바뀌었는지 (서버도 다시 검사한다) */
  const stale = useMemo(() => {
    if (!change || !analysis) return false;
    const p = parseIntentText(activeVersion?.body ?? null, proposedText).value;
    return !p || JSON.stringify(p) !== JSON.stringify(change.proposedBody) || reason !== change.reason || analysis.proposalRevision !== change.proposalRevision;
  }, [change, analysis, proposedText, reason, activeVersion]);

  function resetFor(key: string) {
    const s = SCENARIOS.find((x) => x.key === key) ?? SCENARIOS[0];
    setScenarioKey(s.key);
    setLoadedContractId(null);
    setProposedText(bodyToText(s.proposedBody));
    setReason(s.reason);
    setChange(null);
    setDetail(null);
    setApproved(null);
    setPlanRows([]);
    setError(null);
  }

  async function loadExample() {
    setBusy("load");
    setError(null);
    try {
      const { projectId, proposal } = await client.createDemoProject(scenarioKey);
      if (policy === "auto") await client.setApprovalPolicy(projectId, "auto");
      setSnapshot(await client.getSnapshot(projectId));
      resetFor(scenarioKey);
      if (proposal) {
        setLoadedContractId(proposal.contractId);
        setProposedText(bodyToText(proposal.proposedBody));
        setReason(proposal.reason);
      }
    } catch (err) {
      setError({ step: "load", err });
    } finally {
      setBusy(null);
    }
  }

  async function runAnalysis() {
    if (!snapshot || !contract) return;
    const parsed = parseIntentText(activeVersion?.body ?? null, proposedText);
    if (!parsed.value) return;
    setBusy("analyze");
    setError(null);
    try {
      let c = change;
      if (!c) {
        c = await client.propose({ projectId: snapshot.project.id, contractId: contract.id, baseVersionId: contract.activeVersionId, proposedBody: parsed.value, reason, title: scenario.title });
      } else if (JSON.stringify(parsed.value) !== JSON.stringify(c.proposedBody) || reason !== c.reason) {
        c = await client.updateProposal(c.id, c.revision, parsed.value, reason);
      }
      setChange(c);
      const d = await client.analyze(c.id, c.revision);
      setDetail(d);
      setChange(d.change);
      if (d.analysis?.state === "succeeded") setPlanRows(defaultPlan(d.analysis.findings));
      if (d.change.status === "approved") {
        // 자동 진행 정책이 승인까지 수행한 경우
        setApproved(d);
        setSnapshot(await client.getSnapshot(d.change.projectId));
      }
    } catch (err) {
      setError({ step: "analyze", err });
    } finally {
      setBusy(null);
    }
  }

  const planResult = snapshot && analysis ? buildPlan(planRows, snapshot.tasks, analysis.findings) : null;

  async function approve() {
    if (!change || !analysis || !planResult || planResult.invalid) return;
    setBusy("approve");
    setError(null);
    try {
      const d = await client.approve({ changeId: change.id, analysisId: analysis.id, expectedRevision: change.revision, recipientPlan: planResult.plan, excludedFindings: planResult.excluded });
      setApproved(d);
      setChange(d.change);
      setSnapshot(await client.getSnapshot(d.change.projectId));
    } catch (err) {
      setError({ step: "approve", err });
    } finally {
      setBusy(null);
    }
  }

  const step = approved ? 3 : analysis?.state === "succeeded" ? 3 : snapshot ? 2 : 1;

  return {
    client, scenario, scenarioKey, policy, setPolicy, snapshot, contract, activeVersion, proposedText, setProposedText, reason, setReason,
    change, analysis, approved, planRows, setPlanRows, planResult, busy, error, stale, step,
    loadExample, runAnalysis, approve, chooseScenario: resetFor, currentText: activeVersion ? bodyToText(activeVersion.body) : "",
  };
}

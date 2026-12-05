"use client";

import { useEffect, useState } from "react";
import { AgentImpactMap } from "@/components/cg/AgentImpactMap";
import { DecisionPanel } from "@/components/cg/DecisionPanel";
import { DecisionBriefCard } from "@/components/cg/DecisionBriefCard";
import { ContextDrift } from "@/components/cg/ContextDrift";
import { IntentDiffView } from "@/components/cg/IntentDiff";
import { EventList } from "@/components/cg/EventList";
import { ImpactList } from "@/components/cg/ImpactList";
import { RecipientPlanEditor, buildPlan, defaultPlan, type PlanRow } from "@/components/cg/RecipientPlanEditor";
import { RecipientTable, type RecipientActions } from "@/components/cg/RecipientTable";
import { Badge, Button, Card, InlineError, LoadingBlock } from "@/components/cg/ui";
import { errorMessage, getClient } from "../client";
import { useResource } from "../hooks";
import { IMPORTANCE_LABEL, effectiveImportance } from "../intent";
import { ANALYSIS_STATE, CHANGE_STATUS, shortId } from "../labels";
import type { ActivationReadiness } from "../types";
import { useProject } from "./ProjectContext";

export default function ChangeDetailPage({ changeId }: { changeId: string }) {
  const client = getClient();
  const { snapshot, refresh: refreshProject } = useProject();
  const { data: detail, error, loading, refresh } = useResource(() => client.getChange(changeId), [changeId], 3000);
  const [readinessRaw, setReadiness] = useState<ActivationReadiness | null>(null);
  const [planRows, setPlanRows] = useState<PlanRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const status = detail?.change.status;
  const rev = detail?.change.revision;
  useEffect(() => {
    if (status !== "approved") return;
    client.getActivationReadiness(changeId).then(setReadiness, () => setReadiness(null));
  }, [client, changeId, status, rev, detail?.recipients]);

  const readiness = status === "approved" ? readinessRaw : null;

  if (loading && !detail) return <LoadingBlock label="변경을 불러오는 중" />;
  if (!detail) {
    const e = errorMessage(error);
    return <InlineError title={e.title} detail={e.detail} onRetry={refresh} retryLabel="새로고침" />;
  }

  const { change, analysis, recipients, events } = detail;
  const contract = snapshot.contracts.find((c) => c.id === change.contractId);
  const base = contract?.versions.find((v) => v.id === change.baseVersionId);
  const approvedV = contract?.versions.find((v) => v.id === change.approvedVersionId);
  const isActive = !!approvedV && contract?.activeVersionId === approvedV.id;
  const stale = analysis && analysis.proposalRevision !== change.proposalRevision;
  const rows = planRows ?? (analysis?.state === "succeeded" ? defaultPlan(analysis.findings) : []);
  const plan = analysis ? buildPlan(rows, snapshot.tasks, analysis.findings) : null;

  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
      await Promise.all([refresh(), refreshProject()]);
    } catch (e) {
      setActionError(e);
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const actions: RecipientActions = {
    confirm: (r, note) => act("confirm", () => client.confirm(r.id, r.revision, r.latestReport!.reportHash, note)),
    requestChanges: (r, reason) => act("request", () => client.requestChanges(r.id, r.revision, reason)),
    simulateRespond: client.simulateRespond ? (r, a) => act("sim", () => client.simulateRespond!(r.id, a)) : undefined,
    simulateReport: client.simulateReport ? (r) => act("sim", () => client.simulateReport!(r.id)) : undefined,
    simulateHandshake: client.simulateHandshake ? (r) => act("sim", () => client.simulateHandshake!(r.id)) : undefined,
    resolveHandshake: (r, note) => act("resolve", () => client.resolveHandshake(r.id, r.revision, note)),
  };

  const approveSlot = analysis?.state === "succeeded" && !stale && plan ? (
    <div className="space-y-3">
      <RecipientPlanEditor rows={rows} onChange={setPlanRows} findings={analysis.findings} tasks={snapshot.tasks} agents={snapshot.agents} disabled={busy !== null} />
      {plan.invalid && <p className="text-sm text-cg-danger">{plan.invalid}</p>}
      <Button variant="primary" disabled={!!plan.invalid} busy={busy === "approve"}
        onClick={() => act("approve", () => client.approve({ changeId, analysisId: analysis.id, expectedRevision: change.revision, recipientPlan: plan.plan, excludedFindings: plan.excluded }))}>
        검토한 대상에게 변경 요청 등록
      </Button>
      <p className="text-xs text-cg-muted">승인하면 확인 요청이 수신함에 생성됩니다. 적용 중인 계약은 유지됩니다.</p>
    </div>
  ) : <p className="text-sm text-cg-warning">최신 분석이 없어 승인할 수 없습니다. 재분석이 필요합니다.</p>;

  return (
    <div className="space-y-4">
      <div>
        <p className="cg-mono text-xs text-cg-muted">change {shortId(change.id)} · rev {change.revision}</p>
        <h1 className="text-2xl font-bold text-cg-navy">{change.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={CHANGE_STATUS[change.status].tone}>{CHANGE_STATUS[change.status].label}</Badge>
          <span className="cg-mono">{contract?.key}</span>
          {contract && <Badge tone={effectiveImportance(analysis, contract) === "CORE" ? "warning" : "teal"}>{IMPORTANCE_LABEL[effectiveImportance(analysis, contract)].label}</Badge>}
          <span>기준 <b>v{base?.version}</b>{contract?.activeVersionId === base?.id && <Badge tone="success" className="ml-1">적용 중</Badge>}</span>
          <span>→ {approvedV ? <>승인된 후보 <b>v{approvedV.version}</b>{isActive && <Badge tone="success" className="ml-1">적용 중</Badge>}</> : "제안 초안"}</span>
          {analysis && <Badge tone={ANALYSIS_STATE[stale ? "stale" : analysis.state].tone}>{ANALYSIS_STATE[stale ? "stale" : analysis.state].label}</Badge>}
          {analysis && <span className="text-xs text-cg-muted">분석 엔진 {analysis.engine}</span>}
        </div>
        {error ? <p className="mt-1 text-xs text-cg-danger">자동 새로고침 실패: {errorMessage(error).title}</p> : null}
      </div>
      {actionError ? <InlineError title={errorMessage(actionError).title} detail={errorMessage(actionError).detail} onRetry={refresh} retryLabel="상태 새로고침" /> : null}

      {analysis?.state === "succeeded" && !stale && analysis.decisionBrief && (
        <DecisionBriefCard brief={analysis.decisionBrief} importance={effectiveImportance(analysis, contract)} assessment={analysis.importance} />
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card title="변경 내용 (Intent Diff)">{analysis ? <IntentDiffView base={base?.body} proposed={change.proposedBody} rows={analysis.diff} reason={change.reason} baseLabel={`기준 v${base?.version ?? "?"}`} /> : <p className="text-sm text-cg-muted">분석 전입니다.</p>}</Card>
          {analysis?.state === "succeeded" && (
            <Card title="영향과 근거">
              <div className="mb-4"><AgentImpactMap contractLabel={contract?.key ?? ""} findings={analysis.findings} tasks={snapshot.tasks} agents={snapshot.agents} recipients={recipients} /></div>
              <ImpactList analysis={analysis} tasks={snapshot.tasks} agents={snapshot.agents} />
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <DecisionPanel detail={detail} recipients={recipients} readiness={readiness} approveSlot={approveSlot} busy={busy}
            onReject={(reason) => act("reject", () => client.reject(changeId, change.revision, reason))}
            onActivate={() => act("activate", () => client.activate(changeId, change.revision))} />
          {recipients.length > 0 && <Card title="컨텍스트 상태 (Context Drift)"><ContextDrift snapshot={snapshot} intentId={change.contractId} compact /></Card>}
        </div>
      </div>

      <Card id="recipients" title={`수신자 상태 · 수신함 ${recipients.length}개`}>
        {recipients.length === 0 ? <p className="text-sm text-cg-muted">승인 전이라 생성된 수신함 항목이 없습니다.</p> : (
          <RecipientTable recipients={recipients} agents={snapshot.agents} tasks={snapshot.tasks} actions={actions} readOnly={change.status !== "approved"} />
        )}
      </Card>
      <Card title="이벤트"><EventList events={events} /></Card>
    </div>
  );
}

"use client";

import { useState } from "react";
import { ContextDrift } from "@/components/cg/ContextDrift";
import { IntentDiffView } from "@/components/cg/IntentDiff";
import { Badge, Card } from "@/components/cg/ui";
import { structuralDiff } from "../fixtures/fixture-analysis";
import { IMPORTANCE_LABEL, INTENT_TYPE_LABEL, intentImportance, intentType, isRequirement } from "../intent";
import { CHANGE_STATUS, formatDateTime } from "../labels";
import type { IntentBody } from "../types";
import { useProject } from "./ProjectContext";

function Body({ body }: { body: IntentBody }) {
  if (isRequirement(body)) return <p className="rounded-lg border border-cg-border bg-slate-50 p-3 text-[15px] leading-relaxed">{body.statement}</p>;
  return <pre className="max-h-80 overflow-auto rounded-lg border border-cg-border bg-slate-50 p-3 text-[12.5px]">{JSON.stringify(body, null, 2)}</pre>;
}

/** Intent Registry — 요구사항·기술 결정·API 계약과 버전 이력 (Product Direction Update §7) */
export default function ContractsPage() {
  const { snapshot } = useProject();
  const [selected, setSelected] = useState(snapshot.contracts[0]?.id ?? "");
  const intent = snapshot.contracts.find((c) => c.id === selected) ?? snapshot.contracts[0];
  if (!intent) return <Card title="개발 의도">등록된 의도가 없습니다.</Card>;
  const active = intent.versions.find((v) => v.id === intent.activeVersionId)!;
  const proposal = snapshot.changes.find((c) => c.contractId === intent.id && ["draft", "analyzed", "approved"].includes(c.status));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-cg-navy">개발 의도와 버전</h1>
        <p className="text-sm text-cg-muted">API 계약은 개발 의도의 한 종류입니다. 자연어 요구사항도 같은 방식으로 버전·변경·영향 분석·확인을 거칩니다.</p>
      </div>
      <div role="group" aria-label="의도 선택" className="flex flex-wrap gap-2">
        {snapshot.contracts.map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === intent.id} onClick={() => setSelected(c.id)}
            className={`min-h-11 rounded-lg border px-3 text-left text-sm ${c.id === intent.id ? "border-cg-teal bg-cg-teal-soft font-semibold text-cg-teal" : "border-cg-border bg-white"}`}>
            <Badge tone={intentType(c) === "REQUIREMENT" ? "navy" : "neutral"} className="mr-1">{INTENT_TYPE_LABEL[intentType(c)]}</Badge>
            <Badge tone={intentImportance(c) === "CORE" ? "warning" : "teal"} className="mr-1">{IMPORTANCE_LABEL[intentImportance(c)].label}</Badge>
            <span className="cg-mono">{c.key}</span> · {c.name}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<span>적용 중 버전 <Badge tone="success">v{active.version}</Badge></span>}>
          <Body body={active.body} />
          <p className="mt-2 text-xs text-cg-muted">작성자 {active.authorId ?? "기록 없음"} · {formatDateTime(active.createdAt)}</p>
        </Card>
        <Card title="버전 이력">
          <ul className="space-y-2 text-sm">
            {[...intent.versions].reverse().map((v) => {
              const by = snapshot.changes.find((c) => c.id === v.createdByChangeId);
              return (
                <li key={v.id} className="rounded-lg border border-cg-border p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">v{v.version} <span className="cg-mono text-xs font-normal text-cg-muted">{v.id}</span></span>
                    {v.id === intent.activeVersionId ? <Badge tone="success">적용 중</Badge> : v.version < active.version ? <Badge>이전 버전</Badge> : <Badge tone="teal">승인된 후보 · 활성화 전</Badge>}
                  </div>
                  {isRequirement(v.body) && <p className="mt-1 text-[13px]">{v.body.statement}</p>}
                  <p className="mt-1 flex flex-wrap gap-1 text-xs text-cg-muted">
                    {by && <Badge tone={CHANGE_STATUS[by.status].tone}>{by.title} · {CHANGE_STATUS[by.status].label}</Badge>}
                    <span>{v.authorId ?? ""} · {formatDateTime(v.createdAt)}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <Card title="최신 제안과 비교 (Intent Diff)">
        {proposal ? (
          <>
            <p className="mb-2 text-sm text-cg-muted">{proposal.title} · <Badge tone={CHANGE_STATUS[proposal.status].tone}>{CHANGE_STATUS[proposal.status].label}</Badge> · 제안자 {proposal.proposedBy ?? "기록 없음"}</p>
            <IntentDiffView base={active.body} proposed={proposal.proposedBody} reason={proposal.reason} baseLabel={`적용 중 v${active.version}`}
              rows={isRequirement(active.body) ? [] : structuralDiff(active.body as never, proposal.proposedBody as never)} />
          </>
        ) : (
          <p className="text-sm text-cg-muted">진행 중인 제안이 없습니다. 초안·분석 중인 제안은 적용 중인 의도로 취급하지 않습니다.</p>
        )}
      </Card>
      <Card title="에이전트 확인 상태 (Context Drift)"><ContextDrift snapshot={snapshot} intentId={intent.id} /></Card>
    </div>
  );
}

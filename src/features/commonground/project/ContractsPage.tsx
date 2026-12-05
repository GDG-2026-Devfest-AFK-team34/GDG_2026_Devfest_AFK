"use client";

import { useState } from "react";
import { DiffTable } from "@/components/cg/DiffTable";
import { Badge, Card } from "@/components/cg/ui";
import { structuralDiff } from "../fixtures/fixture-analysis";
import { CHANGE_STATUS, formatDateTime } from "../labels";
import { useProject } from "./ProjectContext";

/** 계약 목록·버전 이력·active와 최신 제안 비교 (design.md 11장) */
export default function ContractsPage() {
  const { snapshot } = useProject();
  const [selected, setSelected] = useState(snapshot.contracts[0]?.id ?? "");
  const contract = snapshot.contracts.find((c) => c.id === selected) ?? snapshot.contracts[0];
  if (!contract) return <Card title="계약">등록된 계약이 없습니다.</Card>;
  const active = contract.versions.find((v) => v.id === contract.activeVersionId)!;
  const proposal = snapshot.changes.find((c) => c.contractId === contract.id && ["draft", "analyzed", "approved"].includes(c.status));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-cg-navy">계약과 버전</h1>
      <div role="group" aria-label="계약 선택" className="flex flex-wrap gap-2">
        {snapshot.contracts.map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === contract.id} onClick={() => setSelected(c.id)}
            className={`min-h-11 rounded-lg border px-3 text-sm ${c.id === contract.id ? "border-cg-teal bg-cg-teal-soft font-semibold text-cg-teal" : "border-cg-border bg-white"}`}>
            <span className="cg-mono">{c.key}</span> · {c.name}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<span>적용 중 버전 <Badge tone="success">v{active.version}</Badge></span>}>
          <pre className="max-h-80 overflow-auto rounded-lg border border-cg-border bg-slate-50 p-3 text-[12.5px]">{JSON.stringify(active.body, null, 2)}</pre>
        </Card>
        <Card title="버전 이력">
          <ul className="space-y-2 text-sm">
            {[...contract.versions].reverse().map((v) => {
              const by = snapshot.changes.find((c) => c.id === v.createdByChangeId);
              return (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cg-border p-2">
                  <span className="font-semibold">v{v.version} <span className="cg-mono text-xs font-normal text-cg-muted">{v.id}</span></span>
                  <span className="flex flex-wrap gap-1">
                    {v.id === contract.activeVersionId ? <Badge tone="success">적용 중</Badge> : v.version < active.version ? <Badge>이전 버전</Badge> : <Badge tone="teal">승인된 후보</Badge>}
                    {by && <Badge tone={CHANGE_STATUS[by.status].tone}>{by.title} · {CHANGE_STATUS[by.status].label}</Badge>}
                    <span className="text-xs text-cg-muted">{formatDateTime(v.createdAt)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <Card title="최신 제안과 비교">
        {proposal ? (
          <>
            <p className="mb-2 text-sm text-cg-muted">{proposal.title} · <Badge tone={CHANGE_STATUS[proposal.status].tone}>{CHANGE_STATUS[proposal.status].label}</Badge></p>
            <DiffTable rows={structuralDiff(active.body, proposal.proposedBody)} reason={proposal.reason} />
          </>
        ) : (
          <p className="text-sm text-cg-muted">진행 중인 제안이 없습니다.</p>
        )}
      </Card>
    </div>
  );
}

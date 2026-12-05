"use client";

import { useState } from "react";
import { GitBranch, Inbox, Sparkles } from "lucide-react";
import type { ChangeProposal, Contract } from "@/types/commonground";
import DependencyGraph from "./DependencyGraph";
import ImpactCard from "./ImpactCard";
import ProposalSwitcher from "./ProposalSwitcher";
import { APPROVAL_LABEL, CATEGORY_LABEL } from "./shared";

interface ImpactGraphPanelProps {
  proposal: ChangeProposal;
  proposals: ChangeProposal[];
  contracts: Contract[];
  onSelectProposal: (id: string) => void;
  onOpenInbox: () => void;
}

export default function ImpactGraphPanel({
  proposal,
  proposals,
  contracts,
  onSelectProposal,
  onOpenInbox,
}: ImpactGraphPanelProps) {
  // Parent remounts this panel per proposal (key), so selection resets naturally.
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  const contract = contracts.find((c) => c.id === proposal.targetContractId);
  const endpoint = contract?.name.split(" (")[0] ?? "";
  const method = endpoint.match(/^(GET|POST|PUT|PATCH|DELETE)\s+/)?.[1];
  const hubLabel = contract
    ? endpoint.replace(/^\S+\s+/, "")
    : CATEGORY_LABEL[proposal.category];
  const hubSubLabel = contract
    ? `${method ?? "API"} · ${contract.version}`
    : "INTENT HUB";
  const impacted = proposal.impacts.filter((i) => i.severity !== "safe");
  const breaking = impacted.filter((i) => i.severity === "breaking").length;
  const approval = APPROVAL_LABEL[proposal.approvalStatus];
  const visible = selectedAgentId
    ? proposal.impacts.filter((i) => i.agentId === selectedAgentId)
    : proposal.impacts;

  return (
    <section
      data-testid="impact-panel"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
            <Sparkles className="h-4 w-4 text-teal-700" />
            영향 분석 결과 · {proposal.authorLabel}
          </div>
          <h2
            data-testid="impact-title"
            className="mt-1 text-base font-bold text-slate-900"
          >
            {proposal.title}
          </h2>
          <p className="mt-1 text-xs text-slate-600">{proposal.rationale}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${approval.cls}`}
        >
          {approval.label}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div
          data-testid="impact-summary"
          className="flex flex-wrap gap-1.5 text-[11px] font-semibold"
        >
          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">
            필수 수정 {breaking}
          </span>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
            확인 권장 {impacted.length - breaking}
          </span>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
            안전 {proposal.impacts.length - impacted.length}
          </span>
        </div>
        <ProposalSwitcher
          proposals={proposals}
          selectedId={proposal.id}
          onSelect={onSelectProposal}
        />
      </div>

      <div className="mt-3 rounded-xl border border-slate-100 bg-gradient-to-br from-slate-50 to-white p-2 sm:p-3">
        <DependencyGraph
          impacts={proposal.impacts}
          authorAgentId={proposal.authorAgentId}
          authorLabel={proposal.authorLabel}
          hubLabel={hubLabel}
          hubSubLabel={hubSubLabel}
          selectedAgentId={selectedAgentId}
          onSelect={setSelectedAgentId}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1 text-[10px] text-slate-500">
          <div className="flex flex-wrap gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-600" /> Breaking
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Review
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-300" /> Safe
            </span>
          </div>
          <span>노드를 클릭하면 해당 에이전트의 영향 근거만 표시됩니다</span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <GitBranch className="h-3.5 w-3.5" />
          {selectedAgentId
            ? "선택한 에이전트 영향 근거"
            : "에이전트별 영향 근거"}
        </h3>
        <div className="flex items-center gap-2">
          {selectedAgentId && (
            <button
              type="button"
              data-testid="graph-clear-selection"
              onClick={() => setSelectedAgentId(null)}
              className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
            >
              전체 보기
            </button>
          )}
          {impacted.length > 0 && (
            <button
              type="button"
              data-testid="goto-inbox"
              onClick={onOpenInbox}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
            >
              <Inbox className="h-3 w-3" /> 인박스 {impacted.length}건 전달됨
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {visible.map((imp) => (
          <ImpactCard
            key={imp.agentId}
            impact={imp}
            highlighted={selectedAgentId === imp.agentId}
            onSelect={() =>
              setSelectedAgentId((cur) =>
                cur === imp.agentId ? null : imp.agentId,
              )
            }
          />
        ))}
      </div>
    </section>
  );
}

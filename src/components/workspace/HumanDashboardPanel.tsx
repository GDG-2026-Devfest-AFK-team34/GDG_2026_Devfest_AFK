import { AlertTriangle, CheckCircle2, GitBranch, ShieldCheck, Undo2, UserCheck } from "lucide-react";
import type { ApprovalStatus, ChangeProposal } from "@/types/commonground";
import ProposalSwitcher from "./ProposalSwitcher";
import SpecDiff from "./SpecDiff";
import { APPROVAL_LABEL, CATEGORY_LABEL, SEVERITY_STYLE } from "./shared";

interface HumanDashboardPanelProps {
  proposal: ChangeProposal;
  proposals: ChangeProposal[];
  onSelectProposal: (id: string) => void;
  onSetApproval: (proposalId: string, status: ApprovalStatus) => void;
}

export default function HumanDashboardPanel({
  proposal,
  proposals,
  onSelectProposal,
  onSetApproval,
}: HumanDashboardPanelProps) {
  const impacted = proposal.impacts.filter((i) => i.severity !== "safe");
  const safe = proposal.impacts.filter((i) => i.severity === "safe");
  const total = proposal.inboxItems.length;
  const completed = proposal.inboxItems.filter((i) => i.status === "completed").length;
  const disputed = proposal.inboxItems.filter((i) => i.status === "disputed").length;
  const readiness = total === 0 ? 100 : Math.round((completed / total) * 100);
  const approval = APPROVAL_LABEL[proposal.approvalStatus];

  return (
    <section data-testid="dashboard-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <UserCheck className="h-4 w-4 text-teal-700" /> 승인 관제 (Human-in-the-loop)
        </h2>
        <ProposalSwitcher
          proposals={proposals}
          selectedId={proposal.id}
          onSelect={onSelectProposal}
          testId="dashboard-proposal-select"
        />
      </div>

      <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <GitBranch className="h-3.5 w-3.5" />
              <span>{proposal.authorLabel}</span>
              <span>•</span>
              <span>{CATEGORY_LABEL[proposal.category]}</span>
            </div>
            <h3 className="mt-1 text-base font-bold text-slate-900">{proposal.title}</h3>
            <p className="mt-1 text-xs text-slate-600">의도: {proposal.rationale}</p>
          </div>
          <span
            data-testid="approval-status"
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${approval.cls}`}
          >
            {approval.label}
          </span>
        </div>

        <div className="mt-4">
          <SpecDiff before={proposal.beforeSpec} after={proposal.afterSpec} testId="dashboard-diff" />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-rose-100 bg-rose-50/40 p-3">
            <p className="flex items-center gap-1 text-xs font-bold text-rose-800">
              <AlertTriangle className="h-3.5 w-3.5" /> 영향받는 에이전트 {impacted.length}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {impacted.length === 0 && <span className="text-[11px] text-slate-500">없음</span>}
              {impacted.map((i) => (
                <span
                  key={i.agentId}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_STYLE[i.severity].badge}`}
                >
                  {i.agentName}
                </span>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-3">
            <p className="flex items-center gap-1 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" /> 영향 없음 (안전) {safe.length}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {safe.map((i) => (
                <span key={i.agentId} className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  {i.agentName}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">에이전트 검증 준비도</span>
            <span data-testid="readiness-value" className="font-bold tabular-nums text-teal-800">
              {completed}/{total} · {readiness}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={readiness}
            data-testid="readiness-bar"
            className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100"
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                readiness === 100 ? "bg-emerald-500" : "bg-teal-600"
              }`}
              style={{ width: `${readiness}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {disputed > 0
              ? `⚠ 이의 제기 ${disputed}건 — 승인 전에 의도를 재확인하세요.`
              : readiness === 100
                ? "모든 영향 에이전트가 수정·검증을 완료했습니다. 안전하게 승인할 수 있습니다."
                : "인박스에서 검증 완료 보고가 모이면 승인 준비도가 100%가 됩니다."}
          </p>
        </div>

        <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            data-testid="reject-proposal"
            onClick={() => onSetApproval(proposal.id, "changes_requested")}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Undo2 className="h-3.5 w-3.5" /> 보완 요청 (Request Changes)
          </button>
          <button
            type="button"
            data-testid="approve-proposal"
            onClick={() => onSetApproval(proposal.id, "approved")}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <ShieldCheck className="h-3.5 w-3.5" /> 최종 승인 (Approve)
          </button>
        </div>
      </article>
    </section>
  );
}

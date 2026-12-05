"use client";

import { ArrowRight, FileJson } from "lucide-react";
import { RECIPIENT_STATUS, VERDICT, VERDICT_ORDER } from "@/features/commonground/labels";
import type { AgentView, ImpactFinding, RecipientDTO, TaskSnapshot } from "@/features/commonground/types";
import { Badge } from "./ui";

const border = {
  affected: "border-t-cg-danger",
  possible: "border-t-cg-warning",
  unknown: "border-t-cg-unknown [border-top-style:dashed]",
  no_evidence: "border-t-cg-border-strong",
} as const;

/**
 * 영향받는 에이전트·작업 한눈에 보기 (그래프 대신 표·목록 우선, design.md 2장 P2 기준).
 * 변경 계약 → 에이전트별 작업 판정 → 수신자 상태를 한 줄로 보여준다.
 */
export function AgentImpactMap({
  contractLabel,
  findings,
  tasks,
  agents,
  recipients = [],
}: {
  contractLabel: string;
  findings: ImpactFinding[];
  tasks: TaskSnapshot[];
  agents: AgentView[];
  recipients?: RecipientDTO[];
}) {
  const rows = agents
    .map((a) => {
      const own = findings.filter((f) => tasks.find((t) => t.id === f.taskId)?.ownerAgentId === a.id);
      const worst = own.map((f) => f.verdict).sort((x, y) => VERDICT_ORDER.indexOf(x) - VERDICT_ORDER.indexOf(y))[0];
      return { agent: a, own, worst, recipient: recipients.find((r) => r.agentId === a.id) };
    })
    .sort((x, y) => VERDICT_ORDER.indexOf(x.worst ?? "no_evidence") - VERDICT_ORDER.indexOf(y.worst ?? "no_evidence"));

  return (
    <div className="@container">
    <div className="flex flex-col gap-3 @4xl:flex-row @4xl:items-stretch">
      <div className="flex items-center gap-2 rounded-xl border border-cg-navy bg-cg-teal-soft p-3 shadow-cg-offset-sm @4xl:w-48 @4xl:flex-col @4xl:justify-center @4xl:text-center">
        <FileJson className="h-5 w-5 text-cg-teal" aria-hidden />
        <div>
          <p className="cg-eyebrow">변경 대상 의도</p>
          <p className="cg-mono cg-wrap text-sm font-bold text-cg-navy">{contractLabel}</p>
        </div>
      </div>
      <ArrowRight className="mx-auto hidden h-5 w-5 self-center text-cg-muted @4xl:block" aria-hidden />
      <ul className="grid flex-1 grid-cols-1 gap-2 @lg:grid-cols-2 @4xl:grid-cols-3" aria-label="에이전트별 영향">
        {rows.map(({ agent, own, worst, recipient }) => (
          <li key={agent.id} className={`rounded-xl border border-t-[5px] border-cg-border bg-white p-3 ${worst ? border[worst] : "border-t-cg-border"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-cg-navy">{agent.displayName}</p>
              {worst ? <Badge tone={VERDICT[worst].tone}>{VERDICT[worst].label}</Badge> : <Badge>분석 대상 작업 없음</Badge>}
            </div>
            <ul className="mt-1 space-y-0.5 text-[13px] text-cg-muted">
              {own.map((f) => (
                <li key={f.taskId}>
                  <a className="underline-offset-2 hover:text-cg-teal hover:underline" href={`#finding-${f.taskId}`}>
                    {tasks.find((t) => t.id === f.taskId)?.title} — {VERDICT[f.verdict].label}
                  </a>
                </li>
              ))}
            </ul>
            {recipient && (
              <p className="mt-2 text-xs">
                수신함 <Badge tone={RECIPIENT_STATUS[recipient.status].tone}>{RECIPIENT_STATUS[recipient.status].label}</Badge>
              </p>
            )}
            {agent.demoRole && <p className="mt-1 text-[11px] text-cg-muted">연결되지 않은 데모 역할</p>}
          </li>
        ))}
      </ul>
    </div>
    </div>
  );
}

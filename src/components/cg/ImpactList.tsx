"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { VERDICT, VERDICT_ORDER } from "@/features/commonground/labels";
import type { AgentView, AnalysisDTO, ImpactFinding, TaskSnapshot } from "@/features/commonground/types";
import { Badge } from "./ui";

/** 판정별 왼쪽 띠: 색 + 선 종류(점선=자료 부족)로 구별하고, 글자 라벨은 배지에 남긴다 */
const BAR = {
  affected: "border-cg-border border-l-cg-danger",
  possible: "border-cg-border border-l-cg-warning",
  unknown: "border-cg-border border-l-cg-unknown [border-left-style:dashed]",
  no_evidence: "border-cg-border border-l-cg-border-strong",
} as const;

/** 근거 카드: 판단 → 원문 → 출처 → 자료 범위 → 다음 확인 (design.md 14장) */
function EvidenceCard({ finding, task }: { finding: ImpactFinding; task?: TaskSnapshot }) {
  const [open, setOpen] = useState(false);
  const first = finding.evidence[0];
  const snippet = first ? task?.snippets.find((s) => s.id === first.sourceId) : undefined;
  return (
    <div className="mt-2 space-y-2 text-sm">
      <p className="text-cg-text">{finding.reason}</p>
      {first ? (
        <div className="rounded-lg border border-cg-border border-l-[3px] border-l-cg-navy bg-cg-sunken">
          <p className="border-b border-cg-border px-3 py-1.5 text-xs text-cg-muted">
            원문 · <span className="cg-mono">{snippet ? `fixture / ${snippet.path}` : first.sourceId}</span>
            {" · "}{first.lineStart}행 · <span className="cg-mono">{first.sourceHash}</span>
          </p>
          <pre className="cg-wrap whitespace-pre-wrap px-3 py-2 text-[13px] text-cg-navy">{first.quote}</pre>
        </div>
      ) : (
        <p className="text-xs text-cg-muted">직접 인용할 원문이 없습니다.</p>
      )}
      {snippet && (
        <button type="button" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-cg-teal" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
          근거 보기 (원문 전체)
        </button>
      )}
      {open && snippet && (
        <pre className="max-h-60 overflow-auto rounded-lg border border-cg-border bg-cg-surface p-3 text-[12.5px] leading-relaxed">
          {snippet.text.split("\n").map((line, i) => (
            <span key={i} className={`block ${finding.evidence.some((e) => i + 1 >= e.lineStart && i + 1 <= e.lineEnd) ? "bg-cg-warning-soft" : ""}`}>
              <span className="mr-3 inline-block w-5 select-none text-right text-cg-muted">{i + 1}</span>{line}
            </span>
          ))}
        </pre>
      )}
      {(finding.suggestedActions.length > 0 || finding.questions.length > 0) && (
        <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-cg-muted">
          {finding.suggestedActions.map((a) => <li key={a}>다음 행동: {a}</li>)}
          {finding.questions.map((q) => <li key={q}>확인 질문: {q}</li>)}
        </ul>
      )}
    </div>
  );
}

export function ImpactList({ analysis, tasks, agents }: { analysis: AnalysisDTO; tasks: TaskSnapshot[]; agents: AgentView[] }) {
  const sorted = [...analysis.findings].sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict));
  const agentName = (id?: string) => agents.find((a) => a.id === id)?.displayName ?? id ?? "-";
  return (
    <div>
      <p className="cg-eyebrow mb-3">
        등록된 {analysis.coverage.registeredTaskCount}개 작업 기준 · 자료가 있는 작업 {analysis.coverage.analyzedTaskCount}개 · 저장소 전체 검사{" "}
        {analysis.coverage.repositoryScanned ? "함" : "안 함"}
      </p>
      <ul className="space-y-3">
        {sorted.map((f) => {
          const task = tasks.find((t) => t.id === f.taskId);
          const v = VERDICT[f.verdict];
          return (
            <li key={f.taskId} id={`finding-${f.taskId}`} className={`rounded-xl border border-l-[5px] bg-white p-3 sm:p-4 ${BAR[f.verdict]}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold tracking-tight text-cg-navy">{agentName(task?.ownerAgentId)} · {task?.title ?? f.taskId}</p>
                  <p className="text-xs text-cg-muted">{v.hint}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Badge tone={v.tone}>{v.label}</Badge>
                  <Badge>{f.derivedBy === "rule" ? "규칙 기반" : f.derivedBy === "ai" ? "AI" : "규칙+AI"}</Badge>
                </div>
              </div>
              <EvidenceCard finding={f} task={task} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

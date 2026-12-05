"use client";

import { VERDICT } from "@/features/commonground/labels";
import type { AgentView, ExcludedFinding, ImpactFinding, RecipientPlanItem, TaskSnapshot } from "@/features/commonground/types";
import { Badge } from "./ui";

export interface PlanRow {
  taskId: string;
  include: boolean;
  excludeReason: string;
}

/** 기본 수신 계획: affected·possible·unknown 작업은 포함, no_evidence는 자동 포함하지 않는다 */
export function defaultPlan(findings: ImpactFinding[]): PlanRow[] {
  return findings.filter((f) => f.verdict !== "no_evidence").map((f) => ({ taskId: f.taskId, include: true, excludeReason: "" }));
}

export function buildPlan(rows: PlanRow[], tasks: TaskSnapshot[], findings: ImpactFinding[]): { plan: RecipientPlanItem[]; excluded: ExcludedFinding[]; invalid: string | null } {
  const byAgent = new Map<string, string[]>();
  for (const r of rows.filter((x) => x.include)) {
    const owner = tasks.find((t) => t.id === r.taskId)?.ownerAgentId;
    if (owner) byAgent.set(owner, [...(byAgent.get(owner) ?? []), r.taskId]);
  }
  const plan = Array.from(byAgent.entries()).map(([agentId, taskIds]) => ({
    agentId,
    taskIds,
    required: true,
    request: taskIds
      .map((id) => {
        const f = findings.find((x) => x.taskId === id);
        const t = tasks.find((x) => x.id === id);
        return f?.verdict === "unknown"
          ? `${t?.title}: 이 작업이 변경 대상 규약을 사용하는지 확인하고 결과를 보고해 주세요.`
          : `${t?.title}: 후보 규약에 맞춰 수정하고 확인 결과를 보고해 주세요.`;
      })
      .join(" "),
  }));
  const excluded = rows.filter((x) => !x.include).map((x) => ({ taskId: x.taskId, reason: x.excludeReason.trim() }));
  const invalid = excluded.some((e) => !e.reason) ? "제외한 작업마다 제외 이유를 입력해야 합니다." : null;
  return { plan, excluded, invalid };
}

export function RecipientPlanEditor({
  rows,
  onChange,
  findings,
  tasks,
  agents,
  disabled,
}: {
  rows: PlanRow[];
  onChange: (rows: PlanRow[]) => void;
  findings: ImpactFinding[];
  tasks: TaskSnapshot[];
  agents: AgentView[];
  disabled?: boolean;
}) {
  const set = (taskId: string, patch: Partial<PlanRow>) => onChange(rows.map((r) => (r.taskId === taskId ? { ...r, ...patch } : r)));
  if (rows.length === 0) return <p className="text-sm text-cg-muted">확인 요청이 필요한 작업이 없습니다.</p>;
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold text-cg-navy">수신 계획 (사람이 검토 · 기본 포함)</legend>
      <ul className="space-y-2">
        {rows.map((r) => {
          const t = tasks.find((x) => x.id === r.taskId);
          const f = findings.find((x) => x.taskId === r.taskId);
          const agent = agents.find((a) => a.id === t?.ownerAgentId)?.displayName ?? t?.ownerAgentId;
          return (
            <li key={r.taskId} className="rounded-lg border border-cg-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={r.include}
                  onClick={() => set(r.taskId, { include: !r.include })}
                  className={`min-h-11 rounded-lg border px-3 text-sm font-semibold ${r.include ? "border-cg-teal bg-cg-teal-soft text-cg-teal" : "border-cg-border bg-white text-cg-muted"}`}
                >
                  {r.include ? "✓ 요청 포함" : "요청 제외"}
                </button>
                <span className="font-semibold text-cg-navy">{agent}</span>
                <span className="text-sm text-cg-muted">{t?.title}</span>
                {f && <Badge tone={VERDICT[f.verdict].tone}>{VERDICT[f.verdict].label}</Badge>}
              </div>
              {!r.include && (
                <div className="mt-2">
                  <label htmlFor={`ex-${r.taskId}`} className="text-xs text-cg-muted">제외 이유 (필수)</label>
                  <input
                    id={`ex-${r.taskId}`}
                    value={r.excludeReason}
                    onChange={(e) => set(r.taskId, { excludeReason: e.target.value })}
                    placeholder="제외하는 이유를 입력하세요"
                    className="mt-1 min-h-11 w-full rounded-lg border border-cg-border px-3 text-sm"
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

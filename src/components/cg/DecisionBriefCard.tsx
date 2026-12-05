"use client";

import { useState } from "react";
import { AlertTriangle, Check, Eye, ListChecks, Scale, Sparkles, X } from "lucide-react";
import { IMPORTANCE_LABEL } from "@/features/commonground/intent";
import type { DecisionBrief, ImportanceAssessment, IntentImportance, PermissionPreview } from "@/features/commonground/types";
import { Badge } from "./ui";

const ENGINE_LABEL: Record<string, string> = {
  "fixture-example": "예시 요약 · 실제 AI 아님",
  "fixture-rule": "분석 결과 정리 · 규칙 기반",
};

/**
 * 결정 카드 — 사람이 핵심 의도 변경을 승인할 때 한 화면에서 판단하도록 요약·예상 결과·위험·미리보기를 모은다.
 * 승인 요청이 여러 번 쌓이면 읽지 않고 수락하게 되므로, 사람 개입은 이 카드 한 번으로 끝내는 것이 목표다.
 */
export function DecisionBriefCard({ brief, importance, assessment }: { brief: DecisionBrief; importance: IntentImportance; assessment?: ImportanceAssessment | null }) {
  const imp = IMPORTANCE_LABEL[importance];
  return (
    <section className="rounded-xl border border-cg-navy bg-white p-4 shadow-cg-offset sm:p-6" data-testid="decision-brief" aria-label="결정 카드">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={importance === "CORE" ? "warning" : "teal"}>{imp.label}</Badge>
        {assessment?.escalated && <Badge tone="danger">규칙으로 핵심 상향</Badge>}
        <Badge tone="neutral"><Sparkles className="h-3 w-3" aria-hidden />{ENGINE_LABEL[brief.engine] ?? `AI 요약 · ${brief.engine}`}</Badge>
      </div>
      <p className="mt-4 text-xl font-bold leading-snug tracking-tight text-cg-navy sm:text-2xl">{brief.headline}</p>
      {importance === "CORE" && <p className="mt-1 text-xs text-cg-muted">{imp.hint}</p>}
      {assessment && <ImportanceReasons assessment={assessment} />}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="flex items-center gap-1 text-sm font-semibold text-cg-navy"><ListChecks className="h-4 w-4" aria-hidden />진행하면</h4>
          {brief.expectedOutcomes.length ? (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{brief.expectedOutcomes.map((o) => <li key={o}>{o}</li>)}</ul>
          ) : <p className="mt-1 text-sm text-cg-muted">바로 수정이 필요한 작업이 없습니다.</p>}
        </div>
        <div>
          <h4 className="flex items-center gap-1 text-sm font-semibold text-cg-warning"><AlertTriangle className="h-4 w-4" aria-hidden />확인할 위험</h4>
          {brief.risks.length ? (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{brief.risks.map((r) => <li key={r}>{r}</li>)}</ul>
          ) : <p className="mt-1 text-sm text-cg-muted">분석에서 찾은 위험이 없습니다.</p>}
        </div>
      </div>

      {brief.preview && <ChangePreview preview={brief.preview} />}
    </section>
  );
}

/** 왜 핵심(또는 일반)인지: ① 등록된 중요도 + ② 규칙 상향 결과를 그대로 보여 준다 */
export function ImportanceReasons({ assessment }: { assessment: ImportanceAssessment }) {
  return (
    <div className="mt-3 rounded-lg border border-cg-border bg-cg-sunken p-3 text-sm" data-testid="importance-reasons">
      <p className="flex items-center gap-1 font-semibold text-cg-navy">
        <Scale className="h-4 w-4" aria-hidden />왜 {assessment.level === "CORE" ? "핵심" : "일반"}인가
        <span className="text-xs font-normal text-cg-muted">· {assessment.engine === "fixture-rule" ? "규칙 판정 · 실제 AI 아님" : assessment.engine}</span>
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{assessment.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      <p className="mt-1 text-xs text-cg-muted">규칙은 중요도를 올리기만 합니다. 핵심을 일반으로 낮추는 것은 owner가 의도 화면에서만 할 수 있습니다.</p>
    </div>
  );
}

/** 변경 전·후 미리보기: 백엔드 동작은 권한 표로, 프런트 화면은 역할별 버튼 노출로 보여 준다 (코드 실행 결과가 아님) */
export function ChangePreview({ preview }: { preview: PermissionPreview }) {
  const [when, setWhen] = useState<"before" | "after">("after");
  return (
    <div className="mt-5 border-t border-cg-navy/30 pt-4" data-testid="change-preview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1 text-sm font-semibold text-cg-navy"><Eye className="h-4 w-4" aria-hidden />미리보기 · {preview.action}</h4>
        <div role="tablist" aria-label="미리보기 시점" className="inline-flex rounded-lg border border-cg-border p-0.5 text-sm">
          {(["before", "after"] as const).map((w) => (
            <button key={w} role="tab" aria-selected={when === w} onClick={() => setWhen(w)} data-testid={`preview-${w}`}
              className={`min-h-11 rounded-md px-3 font-semibold hover:bg-cg-sunken ${when === w ? "bg-cg-navy text-white hover:bg-cg-navy" : "text-cg-muted"}`}>
              {w === "before" ? "변경 전" : "변경 후"}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-semibold text-cg-muted">백엔드 동작 · 권한 표</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-cg-muted"><th className="py-1">역할</th><th>변경 전</th><th>변경 후</th></tr></thead>
            <tbody>
              {preview.rows.map((r) => {
                const changed = r.before !== r.after;
                return (
                  <tr key={r.role} className={`border-t border-cg-border ${changed ? "bg-cg-warning-soft" : ""}`}>
                    <td className="py-1.5 pr-2">{r.role}</td>
                    <td><Allowed ok={r.before} /></td>
                    <td><Allowed ok={r.after} />{r.note && <span className="ml-1 text-xs text-cg-muted">{r.note}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-cg-muted">프런트 화면 · 역할별로 보이는 버튼 ({when === "before" ? "변경 전" : "변경 후"})</p>
          <div className="grid grid-cols-2 gap-2">
            {preview.rows.map((r) => {
              const ok = when === "before" ? r.before : r.after;
              return (
                <div key={r.role} className="rounded-lg border border-cg-border p-2 text-xs">
                  <p className="font-semibold text-cg-navy">{r.role}</p>
                  <div className="mt-1 rounded border border-dashed border-cg-border p-2">
                    <p className="text-cg-muted">게시글 제목</p>
                    <div className="mt-1 flex justify-end">
                      {ok
                        ? <span className="rounded bg-cg-danger px-2 py-0.5 font-semibold text-white">{preview.action.replace(/^게시글\s*/, "")}</span>
                        : <span className="text-cg-muted">버튼 없음</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs text-cg-muted">바뀐 의도를 바탕으로 그린 미리보기입니다. 실제 코드를 실행한 결과가 아닙니다.</p>
    </div>
  );
}

function Allowed({ ok }: { ok: boolean }) {
  return ok
    ? <span className="inline-flex items-center gap-0.5 font-semibold text-cg-success"><Check className="h-4 w-4" aria-hidden />허용</span>
    : <span className="inline-flex items-center gap-0.5 font-semibold text-cg-danger"><X className="h-4 w-4" aria-hidden />거부</span>;
}

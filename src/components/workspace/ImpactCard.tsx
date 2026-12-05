import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { AgentImpact } from "@/types/commonground";
import { ROLE_LABEL, SEVERITY_STYLE } from "./shared";

interface ImpactCardProps {
  impact: AgentImpact;
  highlighted: boolean;
  onSelect: () => void;
}

export default function ImpactCard({ impact, highlighted, onSelect }: ImpactCardProps) {
  const style = SEVERITY_STYLE[impact.severity];
  return (
    <button
      type="button"
      data-testid={`impact-card-${impact.agentId}`}
      onClick={onSelect}
      aria-pressed={highlighted}
      className={`w-full rounded-lg border p-3.5 text-left transition ${style.card} ${
        highlighted ? "ring-2 ring-teal-600 ring-offset-1" : "hover:shadow-sm"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-900">
          {impact.agentName}
          <span className="ml-1.5 font-normal text-slate-400">{ROLE_LABEL[impact.role]}</span>
        </span>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.badge}`}
        >
          {impact.severity === "safe" ? (
            <CheckCircle2 className="h-3 w-3" />
          ) : (
            <AlertTriangle className="h-3 w-3" />
          )}
          {style.label}
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-700">{impact.reason}</p>
      <p className="mt-1.5 text-[11px] font-medium text-slate-600">→ {impact.suggestedAction}</p>
      {impact.matchedSignals.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {impact.matchedSignals.map((sig) => (
            <span
              key={sig}
              className="rounded border border-slate-200 bg-white/80 px-1.5 py-0.5 text-[10px] text-slate-600"
            >
              {sig}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}

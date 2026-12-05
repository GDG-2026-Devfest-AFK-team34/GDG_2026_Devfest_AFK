"use client";

import { computeDrift, DRIFT, SOURCE_LABEL, type DriftRow } from "@/features/commonground/intent";
import { formatDateTime } from "@/features/commonground/labels";
import type { ProjectSnapshot } from "@/features/commonground/types";
import { Badge, EmptyState } from "./ui";

const ORDER = { STALE: 0, UNKNOWN: 1, SYNCED: 2 } as const;

/**
 * 에이전트별 의도 버전 확인 상태 (Context Drift).
 * 조회는 이해의 증거가 아니고, 확인은 구현의 증거가 아니다.
 */
export function ContextDrift({ snapshot, intentId, compact }: { snapshot: ProjectSnapshot; intentId?: string; compact?: boolean }) {
  const rows: DriftRow[] = computeDrift(snapshot)
    .filter((r) => !intentId || r.intentId === intentId)
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  if (rows.length === 0) return <EmptyState title="이 의도를 참조하는 에이전트가 없습니다." />;
  const agentName = (id: string) => snapshot.agents.find((a) => a.id === id)?.displayName ?? id;
  const intent = (id: string) => snapshot.contracts.find((c) => c.id === id);
  const counts = { SYNCED: 0, STALE: 0, UNKNOWN: 0 };
  rows.forEach((r) => counts[r.state]++);
  return (
    <div data-testid="context-drift">
      <p className="mb-2 flex flex-wrap gap-2 text-sm" aria-live="polite">
        <Badge tone="warning">STALE {counts.STALE}</Badge>
        <Badge tone="unknown">UNKNOWN {counts.UNKNOWN}</Badge>
        <Badge tone="success">SYNCED {counts.SYNCED}</Badge>
      </p>
      <ul className="divide-y divide-cg-border rounded-lg border border-cg-border">
        {rows.map((r) => {
          const d = DRIFT[r.state];
          return (
            <li key={`${r.agentId}-${r.intentId}`} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <p className="font-semibold text-cg-navy">
                  {agentName(r.agentId)}
                  {!intentId && <span className="cg-mono ml-2 text-xs font-normal text-cg-muted">{intent(r.intentId)?.key}</span>}
                </p>
                <p className="text-xs text-cg-muted">
                  확인 {r.acknowledged ? <b className="text-cg-text">v{r.acknowledged.acknowledgedVersion}</b> : "없음"} / 최신 승인 <b className="text-cg-text">v{r.latestVersion}</b>
                  {r.latestIsCandidate && <> (활성화 전 후보 · 적용 중 v{r.activeVersion})</>}
                  {!compact && r.acknowledged && <> · {formatDateTime(r.acknowledged.acknowledgedAt)} · {SOURCE_LABEL[r.acknowledged.source]}</>}
                </p>
              </div>
              <span title={d.hint}><Badge tone={d.tone}>{d.label}</Badge></span>
            </li>
          );
        })}
      </ul>
      {!compact && <p className="mt-2 text-xs text-cg-muted">확인은 해당 버전을 명시적으로 확인했다는 기록입니다. 조회만으로는 확인되지 않으며, 확인이 구현 완료를 뜻하지 않습니다.</p>}
    </div>
  );
}

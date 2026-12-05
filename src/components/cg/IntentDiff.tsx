"use client";

import { isRequirement } from "@/features/commonground/intent";
import type { DiffRow, IntentBody } from "@/features/commonground/types";
import { DiffTable } from "./DiffTable";
import { Badge } from "./ui";

type Part = { text: string; kind: "same" | "removed" | "added" };

/** 단어 단위 LCS 비교 — 표시용이며 의미 판정이 아니다 */
export function wordDiff(before: string, after: string): { before: Part[]; after: Part[] } {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const L: Part[] = [];
  const R: Part[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { L.push({ text: a[i], kind: "same" }); R.push({ text: b[j], kind: "same" }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) L.push({ text: a[i++], kind: "removed" });
    else R.push({ text: b[j++], kind: "added" });
  }
  while (i < a.length) L.push({ text: a[i++], kind: "removed" });
  while (j < b.length) R.push({ text: b[j++], kind: "added" });
  return { before: L, after: R };
}

function Line({ parts }: { parts: Part[] }) {
  return (
    <p className="cg-wrap text-[15px] leading-relaxed">
      {parts.map((p, i) =>
        p.kind === "same" ? <span key={i}>{p.text}</span>
          : p.kind === "removed" ? <del key={i} className="rounded bg-cg-danger-soft px-0.5 text-cg-danger decoration-2">{p.text}</del>
            : <ins key={i} className="rounded bg-cg-success-soft px-0.5 font-semibold text-cg-success no-underline">{p.text}</ins>,
      )}
    </p>
  );
}

/** 자연어 요구사항의 이전·제안 문장과 변경 이유 */
export function TextIntentDiff({ before, after, reason, beforeLabel = "이전 버전", afterLabel = "제안" }: {
  before: string; after: string; reason?: string; beforeLabel?: string; afterLabel?: string;
}) {
  const d = wordDiff(before, after);
  return (
    <div className="space-y-3" data-testid="intent-diff">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-cg-border bg-slate-50 p-3">
          <p className="mb-1 text-xs font-semibold text-cg-muted">{beforeLabel}</p>
          <Line parts={d.before} />
        </div>
        <div className="rounded-lg border border-cg-teal/40 bg-white p-3">
          <p className="mb-1 text-xs font-semibold text-cg-teal">{afterLabel}</p>
          <Line parts={d.after} />
        </div>
      </div>
      {reason && <p className="text-sm"><span className="font-semibold text-cg-navy">변경 이유:</span> {reason}</p>}
      <p className="text-xs text-cg-muted">
        <Badge tone="danger" className="mr-1">삭제된 표현</Badge><Badge tone="success" className="mr-1">추가된 표현</Badge>
        API 스키마나 코드가 바뀌지 않아도 개발 의도가 바뀐 것으로 다룹니다.
      </p>
    </div>
  );
}

/** 의도 종류에 맞는 비교: 요구사항은 문장 비교, API 계약은 경로별 구조 표 */
export function IntentDiffView({ base, proposed, rows, reason, baseLabel, proposedLabel }: {
  base: IntentBody | undefined; proposed: IntentBody; rows: DiffRow[]; reason?: string; baseLabel?: string; proposedLabel?: string;
}) {
  if (isRequirement(base) && isRequirement(proposed)) {
    return <TextIntentDiff before={base.statement} after={proposed.statement} reason={reason} beforeLabel={baseLabel} afterLabel={proposedLabel} />;
  }
  return <DiffTable rows={rows} reason={reason} />;
}

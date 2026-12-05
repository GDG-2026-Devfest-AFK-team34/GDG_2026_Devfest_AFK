"use client";

import { DIFF_KIND } from "@/features/commonground/labels";
import type { DiffRow } from "@/features/commonground/types";
import { Badge, EmptyState } from "./ui";

const kindTone = { added: "success", removed: "danger", changed: "warning" } as const;

/** 경로별 변경 표 — 문자열 유사도로 rename을 확정하지 않는다 (design.md 6·11장) */
export function DiffTable({ rows, reason }: { rows: DiffRow[]; reason?: string }) {
  if (rows.length === 0) return <EmptyState title="현재 계약과 제안 사이에 구조 차이가 없습니다." />;
  return (
    <div>
      {reason && (
        <p className="mb-2 text-sm text-cg-muted">
          <span className="font-semibold text-cg-text">사용자가 밝힌 변경 의도:</span> {reason}
          <span className="ml-1 text-xs">(삭제·추가만으로 두 필드가 같은 의미라고 확정하지 않습니다)</span>
        </p>
      )}
      {/* 데스크톱 표 */}
      <div className="hidden overflow-x-auto rounded-lg border border-cg-navy/70 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b-2 border-cg-navy bg-cg-sunken text-xs text-cg-navy">
            <tr>
              <th className="px-3 py-2 font-semibold">경로</th>
              <th className="px-3 py-2 font-semibold">이전 값</th>
              <th className="px-3 py-2 font-semibold">제안 값</th>
              <th className="px-3 py-2 font-semibold">종류</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.path} className="border-t border-cg-border align-top odd:bg-white even:bg-cg-bg/50">
                <td className="cg-mono cg-wrap px-3 py-2 text-[13px] text-cg-navy">{r.path}</td>
                <td className="cg-mono cg-wrap px-3 py-2 text-[13px]">{r.before ?? <span className="text-cg-muted">없음</span>}</td>
                <td className="cg-mono cg-wrap px-3 py-2 text-[13px]">{r.after ?? <span className="text-cg-muted">없음</span>}</td>
                <td className="px-3 py-2"><Badge tone={kindTone[r.kind]}>{DIFF_KIND[r.kind]}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* 모바일 카드 */}
      <ul className="space-y-2 md:hidden">
        {rows.map((r) => (
          <li key={r.path} className="rounded-lg border border-cg-border p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <code className="cg-wrap text-[13px] text-cg-navy">{r.path}</code>
              <Badge tone={kindTone[r.kind]}>{DIFF_KIND[r.kind]}</Badge>
            </div>
            <p className="cg-mono cg-wrap mt-1 text-[13px]">이전: {r.before ?? "없음"}</p>
            <p className="cg-mono cg-wrap text-[13px]">제안: {r.after ?? "없음"}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

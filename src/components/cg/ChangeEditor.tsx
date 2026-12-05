"use client";

import type { ContractDocument } from "@/features/commonground/types";
import { Badge } from "./ui";

export function parseContract(text: string): { value: ContractDocument | null; error: string | null } {
  try {
    const v = JSON.parse(text) as ContractDocument;
    if (!v || typeof v !== "object" || Array.isArray(v)) return { value: null, error: "JSON 객체여야 합니다." };
    for (const k of ["contractKey", "method", "path", "description", "responseSchema"] as const) {
      if (!(k in v)) return { value: null, error: `필수 항목 "${k}"가 없습니다.` };
    }
    if (JSON.stringify(v).includes("$ref")) return { value: null, error: "$ref 참조는 P0에서 지원하지 않습니다." };
    return { value: v, error: null };
  } catch (e) {
    return { value: null, error: `JSON 파싱 오류: ${(e as Error).message}` };
  }
}

const area = "cg-mono min-h-64 w-full rounded-lg border p-3 text-[13px] leading-relaxed focus-visible:outline-3 focus-visible:outline-cg-teal";

/** 일반 textarea 두 개 + 변경 이유. 현재 계약은 읽기 전용 (design.md 6·9장) */
export function ChangeEditor({
  currentText,
  currentVersion,
  proposedText,
  reason,
  onProposedChange,
  onReasonChange,
  disabled,
}: {
  currentText: string;
  currentVersion: number;
  proposedText: string;
  reason: string;
  onProposedChange: (v: string) => void;
  onReasonChange: (v: string) => void;
  disabled?: boolean;
}) {
  const parsed = parseContract(proposedText);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <label htmlFor="cg-current" className="mb-1 flex items-center gap-2 text-sm font-semibold text-cg-navy">
            현재 계약 <Badge tone="success">적용 중 v{currentVersion}</Badge>
          </label>
          <textarea id="cg-current" readOnly value={currentText} placeholder="현재 계약 JSON" className={`${area} border-cg-border bg-slate-50 text-cg-muted`} />
        </div>
        <div>
          <label htmlFor="cg-proposed" className="mb-1 flex items-center gap-2 text-sm font-semibold text-cg-navy">
            제안 계약 <Badge tone="teal">제안 초안 · 승인 시 버전 생성</Badge>
          </label>
          <textarea
            id="cg-proposed"
            value={proposedText}
            disabled={disabled}
            onChange={(e) => onProposedChange(e.target.value)}
            placeholder="변경할 계약 JSON"
            aria-invalid={!!parsed.error}
            aria-describedby="cg-proposed-error"
            spellCheck={false}
            className={`${area} bg-white ${parsed.error ? "border-cg-danger" : "border-cg-border"}`}
          />
          <p id="cg-proposed-error" className="mt-1 min-h-5 text-xs text-cg-danger">{parsed.error ?? ""}</p>
        </div>
      </div>
      <div>
        <label htmlFor="cg-reason" className="mb-1 block text-sm font-semibold text-cg-navy">변경 이유</label>
        <input
          id="cg-reason"
          value={reason}
          disabled={disabled}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="변경 이유를 입력하세요"
          className="min-h-11 w-full rounded-lg border border-cg-border bg-white px-3 text-sm focus-visible:outline-3 focus-visible:outline-cg-teal"
        />
      </div>
      <p className="text-xs text-cg-muted">입력 형식은 P0의 작은 ContractDocument입니다. 전체 OpenAPI나 $ref 문서는 지원하지 않습니다.</p>
    </div>
  );
}

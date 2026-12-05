"use client";

import { isRequirement, parseIntentText } from "@/features/commonground/intent";
import type { IntentBody } from "@/features/commonground/types";
import { Badge } from "./ui";

export { parseContract } from "@/features/commonground/intent";

const area = "cg-mono min-h-64 w-full rounded-lg border p-3 text-[13px] leading-relaxed focus-visible:outline-3 focus-visible:outline-cg-teal";

/** 일반 textarea 두 개 + 변경 이유. 현재 계약은 읽기 전용 (design.md 6·9장) */
export function ChangeEditor({
  baseBody,
  currentText,
  currentVersion,
  proposedText,
  reason,
  onProposedChange,
  onReasonChange,
  disabled,
}: {
  baseBody: IntentBody | null;
  currentText: string;
  currentVersion: number;
  proposedText: string;
  reason: string;
  onProposedChange: (v: string) => void;
  onReasonChange: (v: string) => void;
  disabled?: boolean;
}) {
  const req = isRequirement(baseBody);
  const parsed = parseIntentText(baseBody, proposedText);
  const box = req ? "min-h-28 w-full rounded-lg border p-3 text-[15px] leading-relaxed focus-visible:outline-3 focus-visible:outline-cg-teal" : area;
  const noun = req ? "요구사항" : "계약";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <label htmlFor="cg-current" className="mb-1.5 flex flex-wrap items-center gap-2 text-sm font-bold text-cg-navy">
            현재 {noun} <Badge tone="success">적용 중 v{currentVersion}</Badge>
          </label>
          <textarea id="cg-current" readOnly value={currentText} placeholder={req ? "현재 요구사항" : "현재 계약 JSON"} className={`${box} border-cg-border bg-cg-sunken text-cg-muted`} />
        </div>
        <div>
          <label htmlFor="cg-proposed" className="mb-1.5 flex flex-wrap items-center gap-2 text-sm font-bold text-cg-navy">
            제안 {noun} <Badge tone="teal">제안 초안 · 승인 시 버전 생성</Badge>
          </label>
          <textarea
            id="cg-proposed"
            value={proposedText}
            disabled={disabled}
            onChange={(e) => onProposedChange(e.target.value)}
            placeholder={req ? "변경할 요구사항을 입력하세요" : "변경할 계약 JSON"}
            aria-invalid={!!parsed.error}
            aria-describedby="cg-proposed-error"
            spellCheck={req}
            className={`${box} bg-white ${parsed.error ? "border-cg-danger border-2" : "border-cg-navy/60"}`}
          />
          <p id="cg-proposed-error" className="mt-1 min-h-5 text-xs text-cg-danger">{parsed.error ?? ""}</p>
        </div>
      </div>
      <div>
        <label htmlFor="cg-reason" className="mb-1.5 block text-sm font-bold text-cg-navy">변경 이유</label>
        <input
          id="cg-reason"
          value={reason}
          disabled={disabled}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="변경 이유를 입력하세요"
          className="min-h-11 w-full rounded-lg border border-cg-navy/60 bg-white px-3 text-sm focus-visible:outline-3 focus-visible:outline-cg-teal"
        />
      </div>
      <p className="text-xs text-cg-muted">{req ? "자연어 요구사항·업무 규칙·제약을 그대로 적습니다. 코드나 API 스키마가 바뀌지 않아도 영향 분석 대상입니다." : "입력 형식은 P0의 작은 ContractDocument입니다. 전체 OpenAPI나 $ref 문서는 지원하지 않습니다."}</p>
    </div>
  );
}

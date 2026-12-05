"use client";

import { useState } from "react";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { CHANGE_STATUS } from "@/features/commonground/labels";
import type { ActivationReadiness, ChangeDetail, RecipientDTO } from "@/features/commonground/types";
import { Badge, Button, Card } from "./ui";

/**
 * 승인·거절·활성화 가능 여부 — 서버의 준비 여부와 차단 목록을 그대로 표시한다.
 * 클라이언트에서 정책을 우회하지 않는다 (design.md 6·12장).
 */
export function DecisionPanel({
  detail,
  recipients,
  readiness,
  approveSlot,
  onReject,
  onActivate,
  busy,
}: {
  detail: ChangeDetail;
  recipients: RecipientDTO[];
  readiness: ActivationReadiness | null;
  approveSlot?: React.ReactNode;
  onReject: (reason: string) => Promise<void>;
  onActivate: () => Promise<void>;
  busy: string | null;
}) {
  const [reason, setReason] = useState("");
  const { change } = detail;
  const st = CHANGE_STATUS[change.status];
  const required = recipients.filter((r) => r.required);
  const confirmed = required.filter((r) => r.status === "confirmed" && r.confirmedReportHash === r.latestReport?.reportHash).length;

  return (
    <Card title="결정" actions={<span className="flex flex-wrap gap-1">{change.decidedBy === "auto_policy" && <Badge tone="teal">자동 정책 승인</Badge>}<Badge tone={st.tone}>{st.label}</Badge></span>}>
      {change.status === "analyzed" && (
        <div className="space-y-4">
          {approveSlot}
          <div className="border-t border-cg-border pt-3">
            <label htmlFor="reject-reason" className="text-sm font-semibold text-cg-navy">거절</label>
            <div className="mt-1 flex flex-col gap-3 sm:flex-row">
              <input id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="거절 이유를 입력하세요" className="min-h-11 flex-1 rounded-lg border border-cg-border px-3 text-sm" />
              <Button variant="danger" disabled={!reason.trim()} busy={busy === "reject"} onClick={() => onReject(reason.trim())}>거절</Button>
            </div>
          </div>
        </div>
      )}
      {change.status === "draft" && <p className="text-sm text-cg-muted">분석을 완료해야 승인할 수 있습니다.</p>}
      {change.status === "approved" && (
        <div className="space-y-3">
          <p className="text-sm">필수 응답자 담당자 확인 <b>{confirmed}/{required.length}</b> · 적용 중인 계약은 활성화 전까지 유지됩니다.</p>
          {readiness && !readiness.ready && (
            <div className="rounded-lg border border-cg-warning/40 bg-cg-warning-soft p-3 text-sm text-cg-warning">
              <p className="flex items-center gap-1 font-semibold"><ShieldAlert className="h-4 w-4" aria-hidden />활성화 차단 이유</p>
              <ul className="mt-1 list-disc pl-5">{readiness.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </div>
          )}
          {readiness?.ready && <p className="text-sm text-cg-success">모든 필수 보고가 담당자 확인을 받았습니다. 활성화할 수 있습니다.</p>}
          <Button variant="primary" disabled={!readiness?.ready} busy={busy === "activate"} onClick={onActivate} data-testid="activate-change">활성화</Button>
          <p className="text-xs text-cg-muted">활성화는 공유 계약의 전환입니다. 코드 병합이나 배포가 아닙니다.</p>
        </div>
      )}
      {change.status === "activated" && (
        <p className="flex items-center gap-2 text-sm text-cg-success"><CheckCircle2 className="h-4 w-4" aria-hidden />이 변경을 통한 버전 전환이 수행되었습니다{change.activatedBy === "auto_policy" ? " (자동 정책: 필수 보고 확인 완료 후)" : ""}.</p>
      )}
      {(change.status === "rejected" || change.status === "cancelled") && (
        <p className="text-sm text-cg-muted">{st.label}{change.decisionReason ? ` · 사유: ${change.decisionReason}` : ""}</p>
      )}
    </Card>
  );
}

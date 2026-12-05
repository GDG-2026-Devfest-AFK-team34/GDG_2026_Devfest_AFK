"use client";

import { useState } from "react";
import { CheckCircle2, MessageSquareWarning, Wrench } from "lucide-react";
import type { InboxItem } from "@/types/commonground";
import { INBOX_STATUS_LABEL, ROLE_LABEL } from "./shared";

export type InboxPatch = Pick<InboxItem, "status"> & Partial<Pick<InboxItem, "comment" | "verificationReport">>;

interface InboxItemCardProps {
  item: InboxItem;
  onUpdate: (itemId: string, patch: InboxPatch) => void;
}

export default function InboxItemCard({ item, onUpdate }: InboxItemCardProps) {
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [comment, setComment] = useState("");
  const status = INBOX_STATUS_LABEL[item.status];
  const fixStep = item.actionChecklist[0] ?? "담당 모듈 수정";

  function submitDispute() {
    onUpdate(item.id, {
      status: "disputed",
      comment: comment.trim() || "변경 의도 재확인이 필요합니다.",
    });
    setDisputeOpen(false);
    setComment("");
  }

  return (
    <article
      data-testid={`inbox-item-${item.id}`}
      data-status={item.status}
      className={`rounded-xl border bg-white p-4 shadow-sm ${
        item.status === "unread" ? "border-sky-200" : "border-slate-200"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
          {item.targetAgentName}
          <span className="ml-1 font-normal text-slate-400">{ROLE_LABEL[item.role]}</span>
        </span>
        <span
          data-testid={`inbox-status-${item.id}`}
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.cls}`}
        >
          {status.label}
        </span>
      </div>
      <h3 className="mt-2 text-sm font-bold text-slate-900">{item.title}</h3>
      <p className="mt-1 text-xs text-slate-600">{item.summary}</p>
      <ul className="mt-2 space-y-1 text-xs text-slate-700">
        {item.actionChecklist.map((step) => (
          <li key={step} className="flex gap-1.5">
            <span className={item.status === "completed" ? "text-emerald-600" : "text-slate-400"}>
              {item.status === "completed" ? "✓" : "•"}
            </span>
            {step}
          </li>
        ))}
      </ul>

      {item.status === "accepted" && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
          <p className="flex items-center gap-1 font-semibold">
            <Wrench className="h-3 w-3" /> 수정 시뮬레이션 진행 중
          </p>
          <p className="mt-0.5 font-mono">$ apply-patch → {fixStep}</p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-amber-200">
            <div className="cg-progress-indeterminate h-full w-1/3 rounded-full bg-amber-500" />
          </div>
        </div>
      )}
      {item.status === "disputed" && item.comment && (
        <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
          💬 {item.comment}
        </p>
      )}
      {item.verificationReport && item.status === "completed" && (
        <p className="mt-2 flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" /> {item.verificationReport}
        </p>
      )}

      {disputeOpen && (
        <div className="mt-3 space-y-2">
          <textarea
            data-testid={`inbox-dispute-comment-${item.id}`}
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="이의 사유 (예: 기존 클라이언트 호환 기간 필요)"
            className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-rose-400 focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              data-testid={`inbox-dispute-submit-${item.id}`}
              onClick={submitDispute}
              className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
            >
              이의 제출
            </button>
            <button
              type="button"
              onClick={() => setDisputeOpen(false)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600"
            >
              취소
            </button>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          data-testid={`inbox-accept-${item.id}`}
          onClick={() => onUpdate(item.id, { status: "accepted" })}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Wrench className="h-3 w-3" /> 수락 & 수정 시뮬레이션
        </button>
        <button
          type="button"
          data-testid={`inbox-complete-${item.id}`}
          onClick={() =>
            onUpdate(item.id, {
              status: "completed",
              verificationReport: "타입 검사 & 관련 테스트 100% 통과 (report_completion)",
            })
          }
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
        >
          <CheckCircle2 className="h-3 w-3" /> 수정 & 검증 완료 보고
        </button>
        <button
          type="button"
          data-testid={`inbox-dispute-${item.id}`}
          onClick={() => setDisputeOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
        >
          <MessageSquareWarning className="h-3 w-3" /> 이의 제기
        </button>
      </div>
    </article>
  );
}

"use client";

import { formatTime } from "@/features/commonground/labels";
import type { RecipientDTO } from "@/features/commonground/types";
import { HANDSHAKE_STATUS } from "./HandshakeCard";

type StepState = "done" | "attention" | "todo";

/**
 * 전달 → 의도 확인 → 적용 계획 → 구현 보고 → 사람 확인을 서로 다른 단계로 표시한다.
 * 어떤 단계도 다른 단계를 대신하지 않는다 (Product Direction Update §5).
 */
export function VerificationTimeline({ r }: { r: RecipientDTO }) {
  const hs = r.handshake;
  const confirmedValid = r.status === "confirmed" && r.confirmedReportHash === r.latestReport?.reportHash;
  const steps: { label: string; state: StepState; detail: string }[] = [
    { label: "변경 전달", state: "done", detail: formatTime(r.createdAt) },
    { label: "의도 확인", state: r.acknowledgedAt ? "done" : "todo", detail: r.acknowledgedAt ? `v${r.acknowledgedVersion ?? "?"} · ${formatTime(r.acknowledgedAt)}` : "아직 없음" },
    {
      label: "적용 계획",
      state: !hs ? "todo" : hs.responseStatus === "ACCEPTED" && !hs.humanResolution && hs.alignment?.verdict !== "POSSIBLE_MISUNDERSTANDING" ? "done" : hs.humanResolution ? "done" : "attention",
      detail: hs ? HANDSHAKE_STATUS[hs.responseStatus].label.split(" · ")[0] + (hs.humanResolution ? " · 사람 답변" : "") : "아직 없음",
    },
    { label: "구현 보고", state: r.latestReport ? "done" : "todo", detail: r.latestReport ? formatTime(r.latestReport.submittedAt) : "아직 없음" },
    { label: r.confirmedBy === "auto_policy" ? "자동 확인" : "사람 확인", state: confirmedValid ? "done" : "todo", detail: confirmedValid ? `${r.confirmedBy === "auto_policy" ? "정책 · " : ""}${formatTime(r.confirmedAt)}` : "아직 없음" },
  ];
  const cls: Record<StepState, string> = {
    done: "border-cg-success/50 bg-cg-success-soft text-cg-success",
    attention: "border-cg-warning/60 bg-cg-warning-soft text-cg-warning",
    todo: "border-dashed border-cg-border-strong bg-white text-cg-muted",
  };
  const mark: Record<StepState, string> = { done: "✓", attention: "!", todo: "·" };
  return (
    <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-5" aria-label="검증 단계" data-testid="verification-timeline">
      {steps.map((s, i) => (
        <li key={s.label} className={`rounded-lg border px-2 py-1.5 text-xs ${cls[s.state]}`}>
          <p className="font-semibold"><span aria-hidden>{mark[s.state]} </span>{i + 1}. {s.label}<span className="sr-only"> ({s.state === "done" ? "완료" : s.state === "attention" ? "사람 확인 필요" : "대기"})</span></p>
          <p className="cg-mono mt-0.5 text-[11px]">{s.detail}</p>
        </li>
      ))}
    </ol>
  );
}

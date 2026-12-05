"use client";

import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { formatTime, RECIPIENT_STATUS, shortId } from "@/features/commonground/labels";
import type { AgentView, RecipientDTO, RespondAction, TaskSnapshot } from "@/features/commonground/types";
import { HandshakeCard } from "./HandshakeCard";
import { Badge, Button } from "./ui";
import { VerificationTimeline } from "./VerificationTimeline";

export interface RecipientActions {
  confirm: (r: RecipientDTO, note: string) => Promise<void>;
  requestChanges: (r: RecipientDTO, reason: string) => Promise<void>;
  simulateRespond?: (r: RecipientDTO, action: RespondAction) => Promise<void>;
  simulateReport?: (r: RecipientDTO) => Promise<void>;
  simulateHandshake?: (r: RecipientDTO) => Promise<void>;
  resolveHandshake: (r: RecipientDTO, note: string) => Promise<void>;
}

const NEXT_SIM: Partial<Record<RecipientDTO["status"], { action: RespondAction | "report"; label: string }>> = {
  pending: { action: "acknowledge", label: "수신 확인" },
  acknowledged: { action: "start", label: "작업 시작" },
  in_progress: { action: "report", label: "결과 보고" },
  blocked: { action: "resume", label: "차단 해소" },
};

function Row({ r, agents, tasks, actions, readOnly, busyId, setBusy }: {
  r: RecipientDTO; agents: AgentView[]; tasks: TaskSnapshot[]; actions: RecipientActions; readOnly: boolean;
  busyId: string | null; setBusy: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(r.status === "reported" || (!!r.handshake && !r.handshake.humanResolution && r.handshake.responseStatus !== "ACCEPTED"));
  const [reason, setReason] = useState("");
  const name = agents.find((a) => a.id === r.agentId)?.displayName ?? r.agentId;
  const st = RECIPIENT_STATUS[r.status];
  const sim = NEXT_SIM[r.status];
  const run = async (fn: () => Promise<void>) => {
    setBusy(r.id);
    try { await fn(); } finally { setBusy(null); }
  };
  const confirmedValid = r.status === "confirmed" && r.confirmedReportHash === r.latestReport?.reportHash;
  return (
    <li className="rounded-xl border border-cg-border p-3">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm md:grid-cols-[1.2fr_0.8fr_1fr_0.9fr_1fr_auto] md:items-center">
        <p className="font-bold text-cg-navy">{name}{!r.required && <span className="ml-1 text-xs font-normal text-cg-muted">(선택)</span>}</p>
        <p><span className="text-xs text-cg-muted md:hidden">수신함 </span>생성됨</p>
        <p><Badge tone={st.tone}>{st.label}</Badge></p>
        <p><span className="text-xs text-cg-muted md:hidden">보고 </span><span className="cg-mono text-[13px]">{r.latestReport ? formatTime(r.latestReport.submittedAt) : "아직 없음"}</span></p>
        <p><span className="text-xs text-cg-muted md:hidden">담당자 확인 </span>{confirmedValid ? <span className="text-cg-success">{formatTime(r.confirmedAt)}</span> : r.status === "reported" ? "대기" : "아직 없음"}</p>
        <button type="button" className="col-span-2 min-h-9 justify-self-start text-xs font-semibold text-cg-teal md:col-span-1 md:justify-self-end" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "상세"}
        </button>
      </div>
      <div className="mt-2"><VerificationTimeline r={r} /></div>
      {open && (
        <div className="mt-3 space-y-3 border-t border-cg-border pt-3 text-sm">
          <p className="text-xs text-cg-muted">항목 ID <span className="cg-mono">{shortId(r.id)}</span> · 작업: {r.taskIds.map((id) => tasks.find((t) => t.id === id)?.title ?? id).join(", ")}</p>
          <p><span className="font-semibold">요청 내용:</span> {r.request}</p>
          {r.blockedReason && <p className="text-cg-danger">차단 이유: {r.blockedReason}</p>}
          {r.reviewNote && <p className="text-cg-warning">수정 요청 사유: {r.reviewNote}</p>}
          <HandshakeCard r={r} readOnly={readOnly} busy={busyId === r.id} onResolve={(note) => run(() => actions.resolveHandshake(r, note))} />
          {r.latestReport && (
            <div className="rounded-lg border border-cg-border bg-cg-sunken p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-cg-navy">결과 보고 (에이전트의 주장)</p>
                <Badge>{r.latestReport.resolution === "adapted" ? "반영함" : "해당 없음"}</Badge>
                {r.latestReport.simulated && <Badge tone="warning"><FlaskConical className="h-3 w-3" aria-hidden />예시 응답 재현</Badge>}
              </div>
              <p className="mt-1">{r.latestReport.summary}</p>
              {r.latestReport.changedPaths.length > 0 && <p className="cg-mono cg-wrap mt-1 text-xs text-cg-muted">변경 경로: {r.latestReport.changedPaths.join(", ")}</p>}
              {r.latestReport.limitations.map((l) => <p key={l} className="text-xs text-cg-muted">한계: {l}</p>)}
              <p className="cg-mono mt-1 text-xs text-cg-muted">report_hash {r.latestReport.reportHash}</p>
              {r.status === "confirmed" && !confirmedValid && <p className="text-xs text-cg-danger">이전 확인은 최신 보고와 해시가 달라 유효하지 않습니다.</p>}
            </div>
          )}
          {!readOnly && r.status === "reported" && r.latestReport && (
            <div className="space-y-2">
              <p className="text-xs text-cg-muted">담당자 확인은 이 보고 내용과 report_hash를 사람이 확인했다는 뜻이며, CI·테스트 실행이 아닙니다.</p>
              <div className="flex flex-wrap gap-3">
                <Button variant="primary" busy={busyId === r.id} onClick={() => run(() => actions.confirm(r, ""))}>담당자 확인</Button>
              </div>
              <label htmlFor={`rc-${r.id}`} className="block text-xs text-cg-muted">수정 요청 사유</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input id={`rc-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="수정이 필요한 이유를 입력하세요" className="min-h-11 flex-1 rounded-lg border border-cg-border px-3" />
                <Button variant="danger" disabled={!reason.trim()} busy={busyId === r.id} onClick={() => run(() => actions.requestChanges(r, reason.trim()))}>수정 요청</Button>
              </div>
            </div>
          )}
          {!readOnly && sim && actions.simulateRespond && actions.simulateReport && (
            <div className="rounded-lg border border-dashed border-cg-warning/50 bg-cg-warning-soft/50 p-3">
              <p className="mb-2 text-xs text-cg-warning">예시 응답 재현 — 실제 에이전트 응답이 아닌 시뮬레이션입니다 (simulated로 기록).</p>
              <div className="flex flex-wrap gap-3">
                <Button busy={busyId === r.id} onClick={() => run(() => (sim.action === "report" ? actions.simulateReport!(r) : actions.simulateRespond!(r, sim.action as RespondAction)))}>
                  <FlaskConical className="h-4 w-4" aria-hidden />예시 응답 재현 · {sim.label}
                </Button>
                {(!r.handshake || (r.handshake.humanResolution && r.handshake.responseStatus !== "ACCEPTED") || (r.handshake.humanResolution && r.handshake.alignment?.verdict !== "ALIGNED")) && r.status !== "pending" && actions.simulateHandshake && (
                  <Button busy={busyId === r.id} onClick={() => run(() => actions.simulateHandshake!(r))} data-testid="sim-handshake">
                    <FlaskConical className="h-4 w-4" aria-hidden />예시 응답 재현 · {r.handshake ? "답변 반영해 다시 제출" : "이해 내용 제출"}
                  </Button>
                )}
                {r.status === "in_progress" && (
                  <Button variant="ghost" busy={busyId === r.id} onClick={() => run(() => actions.simulateRespond!(r, "block"))}>차단 재현</Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** 조회·응답·보고·담당자 확인을 서로 다른 사실로 표시한다 (design.md 7·13장) */
export function RecipientTable({ recipients, agents, tasks, actions, readOnly }: {
  recipients: RecipientDTO[]; agents: AgentView[]; tasks: TaskSnapshot[]; actions: RecipientActions; readOnly: boolean;
}) {
  const [busyId, setBusy] = useState<string | null>(null);
  return (
    <div>
      <div className="mb-2 hidden grid-cols-[1.2fr_0.8fr_1fr_0.9fr_1fr_auto] gap-3 px-3 text-xs font-semibold text-cg-muted md:grid">
        <span>수신자</span><span>수신함</span><span>수신자 상태</span><span>보고 시각</span><span>담당자 확인</span><span />
      </div>
      <ul className="space-y-2">
        {recipients.map((r) => (
          <Row key={r.id} r={r} agents={agents} tasks={tasks} actions={actions} readOnly={readOnly} busyId={busyId} setBusy={setBusy} />
        ))}
      </ul>
      {readOnly && <p className="mt-2 text-xs text-cg-muted">이 변경은 더 이상 승인 상태가 아니므로 기록은 읽기 전용입니다.</p>}
    </div>
  );
}

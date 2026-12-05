"use client";

import { useState } from "react";
import { Check, CircleDashed, FlaskConical } from "lucide-react";
import { handshakeNeedsHuman, SOURCE_LABEL } from "@/features/commonground/intent";
import { formatTime, type Tone } from "@/features/commonground/labels";
import type { AlignmentVerdict, HandshakeStatus, RecipientDTO } from "@/features/commonground/types";
import { Badge, Button } from "./ui";

export const HANDSHAKE_STATUS: Record<HandshakeStatus, { label: string; tone: Tone }> = {
  ACCEPTED: { label: "수락 · ACCEPTED", tone: "teal" },
  NEEDS_CLARIFICATION: { label: "확인 요청 · NEEDS_CLARIFICATION", tone: "warning" },
  OBJECTED: { label: "이의 · OBJECTED", tone: "danger" },
};

export const ALIGNMENT: Record<AlignmentVerdict, { label: string; tone: Tone }> = {
  ALIGNED: { label: "이해 일치 · ALIGNED", tone: "success" },
  POSSIBLE_MISUNDERSTANDING: { label: "오해 가능성 · POSSIBLE_MISUNDERSTANDING", tone: "danger" },
  INSUFFICIENT_EVIDENCE: { label: "근거 부족 · INSUFFICIENT_EVIDENCE", tone: "warning" },
};

/** Semantic Handshake: 에이전트가 이해한 내용·적용 계획·우려와 참고용 일치 판단 */
export function HandshakeCard({ r, onResolve, busy, readOnly }: {
  r: RecipientDTO; onResolve?: (note: string) => Promise<void>; busy?: boolean; readOnly?: boolean;
}) {
  const [note, setNote] = useState("");
  const hs = r.handshake;
  if (!hs) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-dashed border-cg-border p-3 text-sm text-cg-muted">
        <CircleDashed className="h-4 w-4" aria-hidden />이해 내용과 적용 계획이 아직 제출되지 않았습니다. 메시지 전달만으로는 조율이 끝난 것이 아닙니다.
      </p>
    );
  }
  const st = HANDSHAKE_STATUS[hs.responseStatus];
  const al = hs.alignment ? ALIGNMENT[hs.alignment.verdict] : null;
  const open = handshakeNeedsHuman(hs);
  return (
    <div className={`rounded-lg border p-3 text-sm ${open ? "border-cg-warning/60 bg-cg-warning-soft/40" : "border-cg-border bg-white"}`} data-testid="handshake-card">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-cg-navy">이해 내용 · v{hs.targetVersion} 대상</p>
        <Badge tone={st.tone}>{st.label}</Badge>
        {hs.source === "browser_simulated" && <Badge tone="warning"><FlaskConical className="h-3 w-3" aria-hidden />예시 응답 재현</Badge>}
        <span className="text-xs text-cg-muted">{SOURCE_LABEL[hs.source]} · {formatTime(hs.submittedAt)}</span>
      </div>
      <blockquote className="mt-2 border-l-4 border-cg-teal/50 pl-3 text-cg-text">“{hs.understoodIntent}”</blockquote>
      {hs.plannedChanges.length > 0 && (
        <div className="mt-2">
          <p className="text-xs font-semibold text-cg-muted">적용 계획</p>
          <ul className="mt-1 space-y-0.5">{hs.plannedChanges.map((p) => <li key={p} className="flex gap-1"><Check className="mt-0.5 h-4 w-4 shrink-0 text-cg-teal" aria-hidden />{p}</li>)}</ul>
        </div>
      )}
      {hs.concerns.length > 0 && (
        <div className="mt-2 text-cg-warning">
          <p className="text-xs font-semibold">우려·확인 질문</p>
          <ul className="list-disc pl-5">{hs.concerns.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      )}
      {al && hs.alignment && (
        <div className="mt-3 rounded-lg border border-cg-border bg-cg-sunken p-2">
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <Badge tone={al.tone}>{al.label}</Badge>
            <span className="text-cg-muted">{hs.alignment.engine === "fixture-rule" ? "키워드 대조 · 의미 검증 전 (규칙 기반, 실제 AI 아님)" : `AI 참고 판단 · ${hs.alignment.engine}`} · 정확성 증명 아님</span>
          </p>
          {hs.alignment.reasons.map((x) => <p key={x} className="mt-1 text-xs">{x}</p>)}
        </div>
      )}
      {hs.alignment && hs.alignment.missingPoints.length > 0 && (
        <p className="mt-1 text-xs">찾지 못한 핵심 단어: {hs.alignment.missingPoints.map((k) => <mark key={k} className="mx-0.5 rounded bg-cg-danger-soft px-1 font-semibold text-cg-danger">{k}</mark>)}</p>
      )}
      {hs.humanResolution && (
        <p className="mt-2 text-xs text-cg-success">사람의 답변 ({formatTime(hs.humanResolution.resolvedAt)}): {hs.humanResolution.note}</p>
      )}
      {open && !readOnly && onResolve && (
        <div className="mt-3 space-y-1">
          <label htmlFor={`hs-${r.id}`} className="block text-xs font-semibold text-cg-navy">사람의 답변 (확인 요청·이의에 대한 결정)</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id={`hs-${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 관리자는 users.role = 'admin'으로 판별합니다"
              className="min-h-11 flex-1 rounded-lg border border-cg-border bg-white px-3" />
            <Button variant="primary" disabled={!note.trim()} busy={busy} onClick={() => onResolve(note.trim())}>답변 기록</Button>
          </div>
          <p className="text-xs text-cg-muted">답변은 기록만 남깁니다. 에이전트가 답변을 반영해 다시 제출해야 하며, 담당자 확인·활성화를 대신하지 않습니다.</p>
        </div>
      )}
    </div>
  );
}

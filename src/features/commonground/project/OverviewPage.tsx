"use client";

import Link from "next/link";
import { ContextDrift } from "@/components/cg/ContextDrift";
import { Badge, Card, EmptyState, KeyValue } from "@/components/cg/ui";
import { INTENT_TYPE_LABEL, intentType } from "../intent";
import { AttentionList, collectAttention } from "./AttentionList";
import { CHANGE_STATUS, formatDateTime, RECIPIENT_STATUS } from "../labels";
import type { ChangeDTO, ProjectSnapshot } from "../types";
import { useProject } from "./ProjectContext";

const OPEN: ChangeDTO["status"][] = ["draft", "analyzed", "approved"];

export function ChangesTable({ snapshot }: { snapshot: ProjectSnapshot }) {
  const changes = [...snapshot.changes].sort((a, b) => Number(!OPEN.includes(a.status)) - Number(!OPEN.includes(b.status)));
  if (changes.length === 0) {
    return (
      <EmptyState title="아직 제안된 변경이 없습니다">
        <Link href="/demo" className="inline-flex min-h-11 items-center rounded-lg bg-cg-teal px-4 text-sm font-semibold text-white">변경 만들기</Link>
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-2">
      {changes.map((c) => {
        const rs = snapshot.recipients.filter((r) => r.changeId === c.id);
        const contract = snapshot.contracts.find((x) => x.id === c.contractId);
        const ver = contract?.versions.find((v) => v.id === c.approvedVersionId)?.version;
        const pending = rs.filter((r) => r.status !== "confirmed").length;
        const st = CHANGE_STATUS[c.status];
        return (
          <li key={c.id} className="grid gap-2 rounded-xl border border-cg-border bg-white p-3 text-sm md:grid-cols-[1.4fr_0.6fr_0.7fr_1.6fr_auto] md:items-center">
            <div><p className="font-semibold text-cg-navy">{c.title}</p><p className="cg-mono text-xs text-cg-muted">{contract?.key}</p></div>
            <p><span className="text-xs text-cg-muted md:hidden">제안 버전 </span>{ver ? `v${ver}` : "초안"}</p>
            <p><Badge tone={st.tone}>{st.label}</Badge></p>
            <p className="text-cg-muted">
              {rs.length === 0 ? "수신자 없음 (승인 전)" : `확인할 소비자 ${rs.length} · 미확인 ${pending}`}
              {rs.length > 0 && <span className="block text-xs">{rs.map((r) => `${snapshot.agents.find((a) => a.id === r.agentId)?.displayName} ${RECIPIENT_STATUS[r.status].label}`).join(" · ")}</span>}
            </p>
            <Link href={`/projects/${snapshot.project.id}/changes/${c.id}`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-cg-border px-3 font-semibold text-cg-teal hover:border-cg-teal">변경 열기</Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function OverviewPage() {
  const { snapshot } = useProject();
  const toReview = snapshot.changes.filter((c) => c.status === "draft" || c.status === "analyzed").length;
  const waiting = snapshot.recipients.filter((r) => ["pending", "acknowledged", "in_progress", "blocked"].includes(r.status) && snapshot.changes.find((c) => c.id === r.changeId)?.status === "approved").length;
  const confirmWait = snapshot.recipients.filter((r) => r.status === "reported").length;
  const attention = collectAttention(snapshot).length;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold text-cg-navy">프로젝트 개요
          <Badge tone={snapshot.project.approvalPolicy === "auto" ? "teal" : "neutral"}>{snapshot.project.approvalPolicy === "auto" ? "자동 진행 · 예외만 사람 확인" : "사람 승인"}</Badge></h1>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          {snapshot.contracts.map((c) => {
            const v = c.versions.find((x) => x.id === c.activeVersionId);
            return <span key={c.id} className="rounded-lg border border-cg-border bg-white px-2 py-1"><Badge tone={intentType(c) === "REQUIREMENT" ? "navy" : "neutral"}>{INTENT_TYPE_LABEL[intentType(c)]}</Badge> <span className="cg-mono">{c.key}</span> <Badge tone="success">적용 중 v{v?.version}</Badge> <span className="text-xs text-cg-muted">마지막 활성화 {formatDateTime(c.lastActivatedAt)}</span></span>;
          })}
        </div>
      </div>
      <Card>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KeyValue label="사람 확인 필요">{attention}</KeyValue>
          <KeyValue label="검토할 변경">{toReview}</KeyValue>
          <KeyValue label="응답 대기">{waiting}</KeyValue>
          <KeyValue label="담당자 확인 대기">{confirmWait}</KeyValue>
        </dl>
        {snapshot.agents.length === 0 && <p className="mt-3 text-sm text-cg-warning">등록된 소비자 0개 · 영향 범위를 확인할 수 없습니다</p>}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="사람 확인 필요"><AttentionList snapshot={snapshot} /></Card>
        <Card title="에이전트 컨텍스트 상태 (Context Drift)"><ContextDrift snapshot={snapshot} compact /></Card>
      </div>
      <Card title="변경 목록"><ChangesTable snapshot={snapshot} /></Card>
    </div>
  );
}

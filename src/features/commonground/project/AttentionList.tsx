"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Badge, EmptyState } from "@/components/cg/ui";
import { computeDrift, handshakeNeedsHuman, intentImportance } from "../intent";
import type { Tone } from "../labels";
import type { ProjectSnapshot } from "../types";

interface Item { key: string; who: string; what: string; tone: Tone; tag: string; href: string }

/** 사람이 지금 처리해야 할 일: 핵심 의도 결정 대기·확인 요청·이의·오해 가능성·차단·보고 확인·오래된 컨텍스트 */
export function collectAttention(snapshot: ProjectSnapshot): Item[] {
  const name = (id: string) => snapshot.agents.find((a) => a.id === id)?.displayName ?? id;
  const base = `/projects/${snapshot.project.id}`;
  const items: Item[] = [];
  // 분석이 끝나 사람 결정을 기다리는 변경 (자동 진행에서는 핵심 의도만 여기 남는다)
  for (const c of snapshot.changes.filter((x) => x.status === "analyzed")) {
    // 자동 진행에서 분석 완료로 남은 변경은 핵심으로 판정된 것 (등록값 또는 규칙 상향)
    const core = snapshot.project.approvalPolicy === "auto" || intentImportance(snapshot.contracts.find((x) => x.id === c.contractId)) === "CORE";
    items.push({ key: `dc-${c.id}`, who: core ? "핵심 변경" : "변경 제안", what: `${c.title} · 결정 카드를 보고 승인 또는 거절`, tone: "warning", tag: "결정 대기", href: `${base}/changes/${c.id}` });
  }
  for (const r of snapshot.recipients) {
    const c = snapshot.changes.find((x) => x.id === r.changeId);
    if (!c || c.status !== "approved") continue;
    const href = `${base}/changes/${c.id}#recipients`;
    const hs = r.handshake;
    if (handshakeNeedsHuman(hs) && hs) {
      const tag = hs.responseStatus === "OBJECTED" ? "이의" : hs.responseStatus === "NEEDS_CLARIFICATION" ? "확인 요청" : "오해 가능성";
      items.push({ key: `hs-${r.id}`, who: name(r.agentId), what: hs.concerns[0] ?? hs.alignment?.reasons[0] ?? "이해 내용 검토 필요", tone: hs.responseStatus === "OBJECTED" ? "danger" : "warning", tag, href });
    }
    if (r.status === "blocked") items.push({ key: `bl-${r.id}`, who: name(r.agentId), what: r.blockedReason ?? "차단됨", tone: "danger", tag: "차단됨", href });
    if (r.status === "reported") items.push({ key: `rp-${r.id}`, who: name(r.agentId), what: `${c.title} 결과 보고 검토`, tone: "warning", tag: "보고 확인 대기", href });
  }
  for (const d of computeDrift(snapshot)) {
    if (d.state === "SYNCED" || !d.latestIsCandidate) continue;
    const intent = snapshot.contracts.find((x) => x.id === d.intentId);
    items.push({
      key: `dr-${d.agentId}-${d.intentId}`, who: name(d.agentId), tone: d.state === "STALE" ? "warning" : "unknown", tag: d.state,
      what: `${intent?.key} 확인 ${d.acknowledged ? `v${d.acknowledged.acknowledgedVersion}` : "없음"} / 최신 승인 v${d.latestVersion}`, href: `${base}/contracts`,
    });
  }
  return items;
}

export function AttentionList({ snapshot }: { snapshot: ProjectSnapshot }) {
  const items = collectAttention(snapshot);
  if (items.length === 0) return <EmptyState title="지금 사람이 처리할 항목이 없습니다." />;
  return (
    <ul className="space-y-2" data-testid="attention-list">
      {items.map((i) => (
        <li key={i.key}>
          <Link href={i.href} className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-cg-border bg-white px-3 py-2 text-sm hover:border-cg-teal">
            <AlertTriangle className="h-4 w-4 shrink-0 text-cg-warning" aria-hidden />
            <Badge tone={i.tone}>{i.tag}</Badge>
            <b className="text-cg-navy">{i.who}</b>
            <span className="cg-wrap min-w-0 flex-1 text-cg-text">{i.what}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

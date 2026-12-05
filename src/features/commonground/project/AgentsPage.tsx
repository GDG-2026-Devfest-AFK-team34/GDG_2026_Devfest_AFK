"use client";

import { Badge, Card } from "@/components/cg/ui";
import { formatDateTime, RECIPIENT_STATUS } from "../labels";
import { useProject } from "./ProjectContext";

/** 등록 이름·담당 범위·최근 명시적 활동·자료 revision (design.md 13장). 조회 이력·접속 여부는 추정하지 않는다. */
export default function AgentsPage() {
  const { snapshot } = useProject();
  const openChange = snapshot.changes.find((c) => c.status === "approved");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-cg-navy">등록된 에이전트</h1>
      <p className="text-sm text-cg-muted">에이전트 {snapshot.agents.length}개 · 작업 {snapshot.tasks.length}개 · 최근 활동은 응답·보고처럼 기록된 호출만 기준으로 합니다.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {snapshot.agents.map((a) => {
          const tasks = snapshot.tasks.filter((t) => t.ownerAgentId === a.id);
          const item = openChange && snapshot.recipients.find((r) => r.changeId === openChange.id && r.agentId === a.id);
          return (
            <Card key={a.id} title={a.displayName} actions={a.demoRole ? <Badge>연결되지 않은 데모 역할</Badge> : <Badge tone="teal">연결됨</Badge>}>
              <p className="text-sm text-cg-muted">담당 범위: {a.scope}</p>
              <p className="text-sm text-cg-muted">마지막 활동: {formatDateTime(a.lastExplicitActivityAt)}</p>
              {item && <p className="mt-1 text-sm">진행 중 변경의 수신함: <Badge tone={RECIPIENT_STATUS[item.status].tone}>{RECIPIENT_STATUS[item.status].label}</Badge></p>}
              <ul className="mt-3 space-y-2">
                {tasks.map((t) => (
                  <li key={t.id} className="rounded-lg border border-cg-border p-2 text-sm">
                    <p className="font-semibold text-cg-navy">{t.title} <span className="cg-mono text-xs font-normal text-cg-muted">rev {t.revision}</span></p>
                    <p className="text-xs text-cg-muted">{t.description}</p>
                    <p className="mt-1 text-xs">
                      {t.referencesDeclared ? t.contractRefs.map((r) => <Badge key={r.contractId} className="mr-1">{r.contractId} · {r.role === "producer" ? "생산자" : "소비자"}</Badge>) : <Badge tone="warning">의존성 미선언</Badge>}
                      <span className="text-cg-muted">코드 조각 {t.snippets.length}개</span>
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

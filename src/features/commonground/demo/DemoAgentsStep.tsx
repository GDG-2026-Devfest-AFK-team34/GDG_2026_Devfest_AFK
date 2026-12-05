"use client";

import { useState } from "react";
import { FlaskConical, MessagesSquare } from "lucide-react";
import { ContextDrift } from "@/components/cg/ContextDrift";
import { RecipientTable, type RecipientActions } from "@/components/cg/RecipientTable";
import { Button, Card, InlineError } from "@/components/cg/ui";
import { errorMessage, type CommonGroundClient } from "../client";
import { useResource } from "../hooks";
import { collectAttention } from "../project/AttentionList";

/**
 * 심사 3단계 이후 이어서 보여 주는 4단계: 에이전트가 바뀐 의도를 어떻게 이해했는지 확인한다.
 * 실제로는 각 에이전트가 MCP(get_inbox → respond_to_change)로 제출한다. fixture에서는 예시 응답 재현으로 같은 흐름을 보여 준다.
 */
export function DemoAgentsStep({ client, projectId, changeId }: { client: CommonGroundClient; projectId: string; changeId: string }) {
  const detail = useResource(() => client.getChange(changeId), [changeId], 3000);
  const snap = useResource(() => client.getSnapshot(projectId), [projectId], 3000);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const canSimulate = !!client.simulateRespond && !!client.simulateHandshake;

  const refresh = () => Promise.all([detail.refresh(), snap.refresh()]);
  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setErr(null);
    try { await fn(); } catch (e) { setErr(e); } finally { await refresh(); setBusy(null); }
  };

  /** 아직 이해 내용을 내지 않은 대상 모두: 버전 확인 → 이해 내용 제출 (예시 응답 재현) */
  const collectAll = () => act("all", async () => {
    const d = await client.getChange(changeId);
    for (const r of d.recipients) {
      if (r.handshake) continue;
      if (r.status === "pending") await client.simulateRespond!(r.id, "acknowledge");
      await client.simulateHandshake!(r.id);
    }
  });

  const d = detail.data;
  const s = snap.data;
  const actions: RecipientActions = {
    confirm: (r, note) => act("confirm", () => client.confirm(r.id, r.revision, r.latestReport!.reportHash, note)),
    requestChanges: (r, reason) => act("request", () => client.requestChanges(r.id, r.revision, reason)),
    simulateRespond: client.simulateRespond ? (r, a) => act("sim", () => client.simulateRespond!(r.id, a)) : undefined,
    simulateReport: client.simulateReport ? (r) => act("sim", () => client.simulateReport!(r.id)) : undefined,
    simulateHandshake: client.simulateHandshake ? (r) => act("sim", () => client.simulateHandshake!(r.id)) : undefined,
    resolveHandshake: (r, note) => act("resolve", () => client.resolveHandshake(r.id, r.revision, note)),
  };
  const pending = d?.recipients.filter((r) => !r.handshake).length ?? 0;
  const attention = s ? collectAttention(s).filter((i) => !i.key.startsWith("dr-")).length : 0;

  return (
    <Card title="4. 에이전트의 이해 확인 (Semantic Handshake)" id="demo-handshake">
      <p className="mb-3 text-sm text-cg-muted">
        메시지 전달은 조율의 끝이 아닙니다. 영향받는 에이전트가 바뀐 의도를 어떻게 이해했고 무엇을 바꿀지 제출해야 합니다.
        실제로는 각 에이전트가 MCP <code className="cg-mono">respond_to_change</code>로 제출합니다.
      </p>
      {canSimulate ? (
        <Button variant="primary" busy={busy === "all"} disabled={pending === 0 || busy !== null} onClick={collectAll} data-testid="demo-collect-handshakes">
          <FlaskConical className="h-4 w-4" aria-hidden />예시 응답 재현 · 영향받는 에이전트 {pending}곳의 이해 내용 받기
        </Button>
      ) : (
        <p className="flex items-center gap-2 text-sm text-cg-muted"><MessagesSquare className="h-4 w-4" aria-hidden />외부 에이전트(MCP)의 응답을 기다리는 중입니다. 3초마다 새로 조회합니다.</p>
      )}
      {err ? <div className="mt-3"><InlineError title={errorMessage(err).title} detail={errorMessage(err).detail} onRetry={refresh} retryLabel="상태 새로고침" /></div> : null}
      {d && s && (
        <div className="mt-4 space-y-4" aria-live="polite">
          {d.recipients.some((r) => r.handshake) && (
            <p className={`rounded-lg border p-3 text-sm font-semibold ${attention ? "border-cg-warning/50 bg-cg-warning-soft text-cg-warning" : "border-cg-success/40 bg-cg-success-soft text-cg-success"}`}>
              {attention ? `사람 확인 필요 ${attention}건 · 아래 카드에서 답변을 기록하면 에이전트가 반영해 다시 제출합니다.` : "제출된 이해 내용에 사람 확인이 필요한 항목이 없습니다."}
            </p>
          )}
          <section>
            <h3 className="mb-2 font-semibold text-cg-navy">컨텍스트 상태</h3>
            <ContextDrift snapshot={s} intentId={d.change.contractId} compact />
          </section>
          <section>
            <h3 className="mb-2 font-semibold text-cg-navy">수신자별 이해 내용과 검증 단계</h3>
            <RecipientTable recipients={d.recipients} agents={s.agents} tasks={s.tasks} actions={actions} readOnly={d.change.status !== "approved"} />
          </section>
        </div>
      )}
    </Card>
  );
}

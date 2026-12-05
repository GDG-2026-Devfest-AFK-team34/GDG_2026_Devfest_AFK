"use client";

import Link from "next/link";
import { CheckCircle2, Play, Send, Sparkles } from "lucide-react";
import { AgentImpactMap } from "@/components/cg/AgentImpactMap";
import { ChangeEditor } from "@/components/cg/ChangeEditor";
import { IntentDiffView } from "@/components/cg/IntentDiff";
import { DataSourceBanner } from "@/components/cg/DataSourceBanner";
import { DecisionBriefCard } from "@/components/cg/DecisionBriefCard";
import { ImpactList } from "@/components/cg/ImpactList";
import { TopBar } from "@/components/cg/ProjectShell";
import { RecipientPlanEditor } from "@/components/cg/RecipientPlanEditor";
import { Badge, Button, Card, InlineError } from "@/components/cg/ui";
import { errorMessage } from "../client";
import { useElapsed } from "../hooks";
import { IMPORTANCE_LABEL, INTENT_TYPE_LABEL, effectiveImportance, intentImportance, intentType, isRequirement, parseIntentText } from "../intent";
import { formatTime, RECIPIENT_STATUS, shortId } from "../labels";
import { SCENARIOS } from "../fixtures/scenarios";
import { DemoAgentsStep } from "./DemoAgentsStep";
import { useDemoFlow } from "./useDemoFlow";

const STEPS = ["예시 불러오기", "변경 영향 분석", "검토 후 승인"];

function Stepper({ step, done }: { step: number; done: boolean }) {
  const reached = done ? STEPS.length : step - 1;
  return (
    <div className="sticky top-0 z-20 -mx-4 border-b border-cg-navy/80 bg-cg-bg/95 px-4 pb-2 pt-2 backdrop-blur">
      <ol className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="심사 3단계">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const state = done || n < step ? "done" : n === step ? "now" : "todo";
          const tile = state === "done" ? "border-cg-success bg-cg-success text-white" : state === "now" ? "border-cg-navy bg-cg-navy text-white shadow-[2px_2px_0_0_var(--color-cg-teal)]" : "border-cg-border-strong bg-cg-surface text-cg-muted";
          const text = state === "todo" ? "text-cg-muted" : "text-cg-navy";
          return (
            <li key={s} aria-current={state === "now" ? "step" : undefined} className="flex min-w-0 flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-3">
              <span className={`cg-num grid h-7 w-7 shrink-0 place-items-center rounded-md border text-[13px] font-semibold ${tile}`}>{state === "done" ? "✓" : n}</span>
              <span className={`text-[13px] font-semibold leading-tight sm:text-sm ${text}`}>{s}</span>
            </li>
          );
        })}
      </ol>
      <div aria-hidden className="mt-2 h-[3px] overflow-hidden rounded-full bg-cg-border">
        <div className="cg-rail h-full w-full bg-cg-teal" style={{ transform: `scaleX(${Math.min(1, (reached + (done ? 0 : 0.5)) / STEPS.length)})` }} />
      </div>
    </div>
  );
}

export default function DemoFlow() {
  const f = useDemoFlow();
  const elapsed = useElapsed(f.busy === "analyze");
  const err = f.error ? errorMessage(f.error.err) : null;
  const parsedOk = !!parseIntentText(f.activeVersion?.body ?? null, f.proposedText).value;
  const req = isRequirement(f.activeVersion?.body);
  const recipients = f.approved?.recipients ?? [];
  const registered = intentImportance(f.contract);
  const importance = effectiveImportance(f.analysis, f.contract);
  const agentName = (id: string) => f.snapshot?.agents.find((a) => a.id === id)?.displayName ?? id;

  return (
    <div className="cg-app min-h-screen">
      <TopBar projectName={f.snapshot?.project.name} demo={!!f.snapshot} />
      <DataSourceBanner />
      <main className="mx-auto max-w-[1120px] space-y-6 px-4 pb-16">
        <div className="cg-rise pt-8">
          <h1 className="cg-h1">변경 영향 체험</h1>
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-cg-muted">개발 의도(요구사항·API 계약) 변경을 제안하고, 영향받는 작업과 근거를 확인한 뒤, 검토한 대상에게 변경 요청을 등록합니다. Git은 코드를, CommonGround는 의도를 동기화합니다.</p>
        </div>
        <Stepper step={f.step} done={!!f.approved} />

        {/* 단계 1 */}
        {!f.snapshot ? (
          <Card title="1. 예시 불러오기">
            <p className="mb-3 text-sm text-cg-muted">예시 프로젝트에는 Frontend·Backend·Testing·Auth·Export의 합성 작업이 등록되어 있습니다. 소비자와 코드 자료는 준비된 예시입니다.</p>
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="예시 변경 선택 (선택 사항)">
              {SCENARIOS.map((s) => (
                <button key={s.key} type="button" aria-pressed={f.scenarioKey === s.key} onClick={() => f.chooseScenario(s.key)}
                  className={`min-h-11 rounded-lg border px-3 text-sm ${f.scenarioKey === s.key ? "border-cg-navy bg-cg-teal-soft font-semibold text-cg-navy shadow-cg-offset-sm" : "border-cg-border-strong bg-white text-cg-muted hover:border-cg-navy hover:text-cg-navy"}`}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="mb-4" role="group" aria-label="진행 방식">
              <p className="cg-eyebrow mb-1.5">진행 방식</p>
              <div className="flex flex-wrap gap-2">
                {([["auto", "자동 진행 (팀 기본)", "일반 의도는 자동, 핵심 의도는 결정 카드로 한 번만 사람 승인"], ["manual", "모두 사람 승인", "승인·보고 확인·활성화를 매번 사람이 수행"]] as const).map(([k, label, hint]) => (
                  <button key={k} type="button" aria-pressed={f.policy === k} onClick={() => f.setPolicy(k)} data-testid={`policy-${k}`}
                    className={`min-h-11 rounded-lg border px-3 py-1 text-left text-sm ${f.policy === k ? "border-cg-navy bg-cg-teal-soft text-cg-navy shadow-cg-offset-sm" : "border-cg-border-strong bg-white text-cg-muted hover:border-cg-navy hover:text-cg-navy"}`}>
                    <b>{label}</b><span className="block text-xs">{hint}</span>
                  </button>
                ))}
              </div>
            </div>
            <Button variant="primary" busy={f.busy === "load"} onClick={f.loadExample} data-testid="demo-load">
              <Play className="h-4 w-4" aria-hidden />예시 프로젝트로 체험
            </Button>
            {err && f.error?.step === "load" && <div className="mt-3"><InlineError title={err.title} detail={err.detail} onRetry={f.loadExample} /></div>}
          </Card>
        ) : (
          <Card title={`1. 현재 ${req ? "요구사항" : "계약"}과 변경안`} actions={<span className="flex flex-wrap gap-1"><Badge tone={req ? "navy" : "neutral"}>{INTENT_TYPE_LABEL[intentType(f.contract)]}</Badge><Badge tone={registered === "CORE" ? "warning" : "teal"}>등록 · {IMPORTANCE_LABEL[registered].label}</Badge><Badge tone="success">예시 불러옴</Badge></span>}>
            <ChangeEditor baseBody={f.activeVersion?.body ?? null} currentText={f.currentText} currentVersion={f.activeVersion?.version ?? 1} proposedText={f.proposedText} reason={f.reason}
              onProposedChange={f.setProposedText} onReasonChange={f.setReason} disabled={!!f.approved || f.busy !== null} />
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-cg-navy">등록된 작업 {f.snapshot.tasks.length}개 보기 (연결되지 않은 데모 역할)</summary>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {f.snapshot.tasks.map((t) => (
                  <li key={t.id} className="rounded-lg border border-cg-border bg-cg-bg/60 p-2.5">
                    <b>{agentName(t.ownerAgentId)}</b> · {t.title}
                    <p className="text-xs text-cg-muted">{t.referencesDeclared ? `참조: ${t.contractRefs.map((r) => `${r.contractId} (${r.role})`).join(", ")}` : "의존성 미선언 · 코드 없음"}</p>
                  </li>
                ))}
              </ul>
            </details>
          </Card>
        )}

        {/* 단계 2 */}
        {f.snapshot && (
          <Card title="2. 변경 영향 분석" actions={f.analysis && <Badge tone={f.stale ? "warning" : "teal"}>{f.stale ? "재분석 필요" : f.client.source === "api" ? "실제 분석 완료" : "fixture 규칙 분석 완료"}</Badge>}>
            <div className="flex flex-wrap items-center gap-3" aria-live="polite">
              <Button variant="primary" busy={f.busy === "analyze"} disabled={!parsedOk || !!f.approved || f.busy !== null} onClick={f.runAnalysis} data-testid="demo-analyze">
                <Sparkles className="h-4 w-4" aria-hidden />{f.analysis ? "다시 분석" : "변경 영향 분석"}
              </Button>
              {f.busy === "analyze" && <span className="text-sm text-cg-muted">변경과 등록 자료를 분석하는 중 · {elapsed}초</span>}
              {f.analysis && !f.busy && <span className="text-sm text-cg-text">{f.analysis.summary}</span>}
            </div>
            {err && f.error?.step === "analyze" && <div className="mt-3"><InlineError title={err.title} detail={err.detail} onRetry={f.runAnalysis} retryLabel="다시 분석" /></div>}
            {f.analysis?.state === "failed" && <div className="mt-3"><InlineError title={`분석 실패: ${f.analysis.error?.message ?? "원인 미상"}`} detail={f.analysis.error?.code} onRetry={f.runAnalysis} retryLabel="다시 분석" /></div>}
            {f.analysis?.state === "succeeded" && f.snapshot && (
              <div className={`mt-4 space-y-5 ${f.stale ? "opacity-50" : ""}`}>
                <section><h3 className="mb-2 text-[15px] font-bold tracking-tight text-cg-navy">영향받는 에이전트</h3>
                  <AgentImpactMap contractLabel={f.contract?.key ?? ""} findings={f.analysis.findings} tasks={f.snapshot.tasks} agents={f.snapshot.agents} recipients={recipients} /></section>
                <section><h3 className="mb-2 text-[15px] font-bold tracking-tight text-cg-navy">{req ? "의도 변경 (Intent Diff)" : "구조 변경"}</h3>
                  <IntentDiffView base={f.activeVersion?.body} proposed={f.change?.proposedBody ?? f.activeVersion!.body} rows={f.analysis.diff} reason={f.change?.reason} baseLabel={`적용 중 v${f.activeVersion?.version ?? 1}`} /></section>
                <section><h3 className="mb-2 text-[15px] font-bold tracking-tight text-cg-navy">작업별 영향과 근거</h3><ImpactList analysis={f.analysis} tasks={f.snapshot.tasks} agents={f.snapshot.agents} /></section>
              </div>
            )}
          </Card>
        )}

        {/* 단계 3 */}
        {f.analysis?.state === "succeeded" && f.snapshot && (
          <Card title="3. 검토 후 승인">
            {!f.approved ? (
              <div className="space-y-3">
                {f.analysis.decisionBrief && !f.stale && <DecisionBriefCard brief={f.analysis.decisionBrief} importance={importance} assessment={f.analysis.importance} />}
                {f.policy === "auto" && importance === "CORE" && (
                  <p className="rounded-lg border-l-4 border-cg-warning bg-cg-warning-soft p-3 text-sm text-cg-warning">{f.analysis.importance?.escalated ? "일반 의도지만 규칙에 걸려 핵심으로 올라갔기 때문에" : "핵심 의도라"} 자동 진행이 여기서 멈췄습니다. 위 결정 카드를 보고 한 번만 승인하면, 이후 확인·보고·활성화는 자동으로 진행되고 문제가 있을 때만 다시 묻습니다.</p>
                )}
                <details className="text-sm"><summary className="cursor-pointer font-semibold text-cg-navy">받는 대상 세부 조정 (선택)</summary><div className="mt-2">
                <RecipientPlanEditor rows={f.planRows} onChange={f.setPlanRows} findings={f.analysis.findings} tasks={f.snapshot.tasks} agents={f.snapshot.agents} disabled={f.busy !== null} />
                </div></details>
                {f.planResult?.invalid && <p className="text-sm text-cg-danger">{f.planResult.invalid}</p>}
                {f.stale && <p className="text-sm text-cg-warning">입력이 분석 이후 바뀌었습니다. 다시 분석해야 승인할 수 있습니다.</p>}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Button variant="primary" busy={f.busy === "approve"} disabled={f.stale || !!f.planResult?.invalid || f.busy !== null} onClick={f.approve} data-testid="demo-approve">
                    <Send className="h-4 w-4" aria-hidden />{f.policy === "auto" && importance === "CORE" ? "핵심 의도 승인 · 이후 자동 진행" : "검토한 대상에게 변경 요청 등록"}
                  </Button>
                  <p className="text-sm text-cg-muted">승인하면 확인 요청이 수신함에 생성됩니다. 적용 중인 계약은 유지됩니다.</p>
                </div>
                {err && f.error?.step === "approve" && <InlineError title={err.title} detail={err.detail} onRetry={f.approve} />}
              </div>
            ) : (
              <div className="space-y-3" aria-live="polite">
                <div className="flex items-start gap-2 rounded-lg border border-cg-success bg-cg-success-soft p-4 text-cg-success shadow-[3px_3px_0_0_var(--color-cg-success)]">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                  <div>
                    <p className="font-bold">{f.approved.change.decidedBy === "auto_policy" ? "자동 정책으로 승인" : "승인 완료"} · 확인 요청 {recipients.length}개 생성 · 적용 중인 계약 v{f.activeVersion?.version ?? 1} 유지</p>
                    <p className="cg-mono text-xs">변경 ID {shortId(f.approved.change.id)} · {formatTime(f.approved.change.approvedAt)} · {f.client.source === "api" ? "서버 저장" : "브라우저 fixture 저장"}</p>
                  </div>
                </div>
                <ul className="divide-y divide-cg-border rounded-lg border border-cg-border bg-white text-sm">
                  {recipients.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span><b>{agentName(r.agentId)}</b> <span className="cg-mono text-xs text-cg-muted">{shortId(r.id)}</span></span>
                      <Badge tone={RECIPIENT_STATUS[r.status].tone}>{RECIPIENT_STATUS[r.status].label}</Badge>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-cg-muted">승인된 새 버전을 아직 확인하지 않은 에이전트는 STALE 또는 UNKNOWN으로 표시됩니다. 아래 4단계에서 이어집니다.</p>
                <Link href={`/projects/${f.approved.change.projectId}/changes/${f.approved.change.id}`} className="cg-press inline-flex min-h-11 items-center rounded-lg border border-cg-navy bg-white px-4 text-sm font-semibold text-cg-navy hover:bg-cg-teal-soft hover:shadow-cg-offset-sm" data-testid="demo-open-change">
                  변경 상세에서 확인·이해 내용·보고·사람 확인 이어가기 →
                </Link>
              </div>
            )}
          </Card>
        )}

        {/* 단계 4 (심사 3단계 이후 선택) */}
        {f.approved && <DemoAgentsStep client={f.client} projectId={f.approved.change.projectId} changeId={f.approved.change.id} />}
      </main>
    </div>
  );
}

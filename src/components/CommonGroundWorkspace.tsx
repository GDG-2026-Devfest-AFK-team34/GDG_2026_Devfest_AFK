"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  FileCode2,
  GitBranch,
  Inbox,
  Layers,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  INITIAL_AGENTS,
  INITIAL_CONTRACTS,
  INITIAL_SHARED_DECISIONS,
  INITIAL_TASKS,
  SCENARIO_PRESETS,
} from "@/data/seed";
import { analyzeChangeImpact } from "@/lib/impact-engine";
import type {
  Agent,
  ChangeProposal,
  Contract,
  InboxItemStatus,
  ScenarioPreset,
  SharedDecision,
} from "@/types/commonground";

type TabKey = "impact" | "inbox" | "dashboard" | "memory" | "contracts";

const STORAGE_KEY = "commonground-workspace-v1";

function createInitialProposal(): ChangeProposal {
  const first = SCENARIO_PRESETS[0];
  return analyzeChangeImpact({
    id: "prop-initial-user-api",
    timestamp: "2026-12-05T14:00:00Z",
    title: first.title,
    authorAgentId: first.authorAgentId,
    category: first.category,
    rationale: first.rationale,
    targetContractId: first.targetContractId,
    beforeSpec: first.beforeSpec,
    afterSpec: first.afterSpec,
    agents: INITIAL_AGENTS,
    tasks: INITIAL_TASKS,
    contracts: INITIAL_CONTRACTS,
    decisions: INITIAL_SHARED_DECISIONS,
  });
}

export default function CommonGroundWorkspace() {
  const [activeTab, setActiveTab] = useState<TabKey>("impact");
  const [agents] = useState<Agent[]>(INITIAL_AGENTS);
  const [decisions, setDecisions] = useState<SharedDecision[]>(
    INITIAL_SHARED_DECISIONS
  );
  const [contracts] = useState<Contract[]>(INITIAL_CONTRACTS);
  const [proposals, setProposals] = useState<ChangeProposal[]>(() => [
    createInitialProposal(),
  ]);
  const [selectedProposalId, setSelectedProposalId] = useState<string>(
    () => proposals[0]?.id ?? ""
  );
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>("all");

  // Custom change form state
  const [formTitle, setFormTitle] = useState(SCENARIO_PRESETS[0].title);
  const [formAuthorId, setFormAuthorId] = useState(
    SCENARIO_PRESETS[0].authorAgentId
  );
  const [formCategory, setFormCategory] = useState<ChangeProposal["category"]>(
    SCENARIO_PRESETS[0].category
  );
  const [formRationale, setFormRationale] = useState(
    SCENARIO_PRESETS[0].rationale
  );
  const [formBefore, setFormBefore] = useState(SCENARIO_PRESETS[0].beforeSpec);
  const [formAfter, setFormAfter] = useState(SCENARIO_PRESETS[0].afterSpec);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  // Shared decision quick add
  const [newDecisionTitle, setNewDecisionTitle] = useState("");
  const [newDecisionRule, setNewDecisionRule] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!saved) return;
        const parsed = JSON.parse(saved) as {
          proposals?: ChangeProposal[];
          decisions?: SharedDecision[];
        };
        if (parsed.proposals && parsed.proposals.length > 0) {
          setProposals(parsed.proposals);
          setSelectedProposalId(parsed.proposals[0].id);
        }
        if (parsed.decisions && parsed.decisions.length > 0) {
          setDecisions(parsed.decisions);
        }
      } catch {
        // Ignore malformed localStorage
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ proposals, decisions })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [proposals, decisions]);

  const activeProposal = useMemo(
    () =>
      proposals.find((p) => p.id === selectedProposalId) ?? proposals[0] ?? null,
    [proposals, selectedProposalId]
  );

  const allInboxItems = useMemo(
    () => proposals.flatMap((p) => p.inboxItems),
    [proposals]
  );

  const filteredInboxItems = useMemo(
    () =>
      selectedAgentFilter === "all"
        ? allInboxItems
        : allInboxItems.filter((item) => item.targetAgentId === selectedAgentFilter),
    [allInboxItems, selectedAgentFilter]
  );

  const metrics = useMemo(() => {
    const caughtImpacts = proposals.reduce(
      (acc, p) => acc + p.impacts.filter((i) => i.severity !== "safe").length,
      0
    );
    const completedInbox = allInboxItems.filter(
      (i) => i.status === "completed"
    ).length;
    const approvedCount = proposals.filter(
      (p) => p.approvalStatus === "approved"
    ).length;
    const savedMessages = caughtImpacts * 4 + completedInbox * 2;
    const savedMinutes = caughtImpacts * 18 + completedInbox * 10;
    return {
      caughtImpacts,
      completedInbox,
      approvedCount,
      savedMessages,
      savedMinutes,
    };
  }, [proposals, allInboxItems]);

  async function runImpactAnalysis(overrides?: Partial<ScenarioPreset>) {
    setIsAnalyzing(true);
    const payload = {
      title: overrides?.title ?? formTitle,
      authorAgentId: overrides?.authorAgentId ?? formAuthorId,
      category: overrides?.category ?? formCategory,
      rationale: overrides?.rationale ?? formRationale,
      targetContractId:
        overrides?.targetContractId ??
        (formCategory === "api_contract" ? "contract-user-api" : undefined),
      beforeSpec: overrides?.beforeSpec ?? formBefore,
      afterSpec: overrides?.afterSpec ?? formAfter,
    };

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as { proposal: ChangeProposal };
        setProposals((prev) => [data.proposal, ...prev]);
        setSelectedProposalId(data.proposal.id);
        setIsAnalyzing(false);
        return;
      }
    } catch {
      // Fallback to client engine
    }

    const fallback = analyzeChangeImpact({
      ...payload,
      agents,
      tasks: INITIAL_TASKS,
      contracts,
      decisions,
    });
    setProposals((prev) => [fallback, ...prev]);
    setSelectedProposalId(fallback.id);
    setIsAnalyzing(false);
  }

  function applyPreset(preset: ScenarioPreset) {
    setFormTitle(preset.title);
    setFormAuthorId(preset.authorAgentId);
    setFormCategory(preset.category);
    setFormRationale(preset.rationale);
    setFormBefore(preset.beforeSpec);
    setFormAfter(preset.afterSpec);
    void runImpactAnalysis(preset);
  }

  function updateInboxStatus(itemId: string, nextStatus: InboxItemStatus) {
    setProposals((prev) =>
      prev.map((p) => ({
        ...p,
        inboxItems: p.inboxItems.map((item) =>
          item.id === itemId
            ? {
                ...item,
                status: nextStatus,
                verificationReport:
                  nextStatus === "completed"
                    ? "타입 검사 & 관련 테스트 100% 통과 (report_completion)"
                    : item.verificationReport,
                updatedAt: new Date().toISOString(),
              }
            : item
        ),
      }))
    );
  }

  function updateProposalApproval(
    proposalId: string,
    status: ChangeProposal["approvalStatus"]
  ) {
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId ? { ...p, approvalStatus: status } : p
      )
    );
  }

  function addDecision() {
    if (!newDecisionTitle.trim() || !newDecisionRule.trim()) return;
    const item: SharedDecision = {
      id: `dec-${Date.now()}`,
      version: 1,
      title: newDecisionTitle.trim(),
      rule: newDecisionRule.trim(),
      rationale: "대시보드에서 팀 합의 규칙으로 추가됨",
      author: "Human Lead",
      affectedRoles: ["frontend", "backend", "testing"],
      tags: ["TeamRule"],
      updatedAt: new Date().toISOString(),
    };
    setDecisions((prev) => [item, ...prev]);
    setNewDecisionTitle("");
    setNewDecisionRule("");
  }

  function handleReset() {
    const initial = createInitialProposal();
    setProposals([initial]);
    setSelectedProposalId(initial.id);
    setDecisions(INITIAL_SHARED_DECISIONS);
    localStorage.removeItem(STORAGE_KEY);
  }

  async function copyAgentsMarkdown() {
    const md = [
      "# AGENTS.md (Exported from CommonGround)",
      "",
      "## Shared Decisions",
      ...decisions.map((d) => `- [v${d.version}] **${d.title}**: ${d.rule}`),
      "",
      "## Active Contracts",
      ...contracts.map((c) => `- **${c.name}** (${c.version}): fields [${c.fields.join(", ")}]`),
    ].join("\n");
    await navigator.clipboard.writeText(md);
    setCopiedLabel("AGENTS.md 복사 완료");
    setTimeout(() => setCopiedLabel(null), 2000);
  }

  const unreadInboxCount = allInboxItems.filter((i) => i.status === "unread").length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white font-bold">
              CG
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  CommonGround
                </h1>
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800 border border-teal-200">
                  Team 34 · Intent Sync
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Git synchronizes code. CommonGround synchronizes intent.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyAgentsMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
              {copiedLabel ?? "AGENTS.md 내보내기"}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              초기화
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {(
            [
              { id: "impact", label: "영향 분석 (Impact Engine)", icon: Activity },
              {
                id: "inbox",
                label: `에이전트 인박스 (${unreadInboxCount})`,
                icon: Inbox,
              },
              { id: "dashboard", label: "승인 관제 (Human Dashboard)", icon: UserCheck },
              { id: "memory", label: "공유 기억 (Shared Memory)", icon: Layers },
              { id: "contracts", label: "API 계약 (Contracts)", icon: FileCode2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
                activeTab === id
                  ? "border-teal-700 text-teal-800"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Productivity KPI Strip */}
      <section className="mx-auto max-w-7xl px-4 pt-5 sm:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-xs text-slate-500">감지된 영향 모듈</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {metrics.caughtImpacts}건
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-xs text-slate-500">에이전트 검증 완료</p>
            <p className="mt-1 text-xl font-bold text-teal-700">
              {metrics.completedInbox} / {allInboxItems.length}건
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-xs text-slate-500">절감된 조율 메시지</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {metrics.savedMessages}회
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-xs text-slate-500">예상 절약 시간</p>
            <p className="mt-1 text-xl font-bold text-emerald-700">
              {metrics.savedMinutes}분
            </p>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "impact" && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Proposal Form & Presets */}
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900">
                    1-Click 시나리오 프리셋
                  </h2>
                  <span className="text-xs text-slate-400">즉시 분석 실행</span>
                </div>
                <div className="mt-3 flex flex-col gap-2">
                  {SCENARIO_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-teal-400 hover:bg-teal-50/40"
                    >
                      <span className="inline-block rounded bg-teal-100 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                        {preset.badge}
                      </span>
                      <p className="mt-1 text-xs font-semibold text-slate-900">
                        {preset.title}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-bold text-slate-900">
                  직접 변경 제안 등록 (Propose Change)
                </h2>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      변경 제목
                    </label>
                    <input
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        제안 주체
                      </label>
                      <select
                        value={formAuthorId}
                        onChange={(e) => setFormAuthorId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white"
                      >
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        변경 유형
                      </label>
                      <select
                        value={formCategory}
                        onChange={(e) =>
                          setFormCategory(
                            e.target.value as ChangeProposal["category"]
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white"
                      >
                        <option value="api_contract">API 계약 변경</option>
                        <option value="product_policy">기획/요금제 정책</option>
                        <option value="shared_decision">공유 규칙/인증</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      변경 이유 (Intent)
                    </label>
                    <input
                      value={formRationale}
                      onChange={(e) => setFormRationale(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        Before Spec
                      </label>
                      <textarea
                        rows={4}
                        value={formBefore}
                        onChange={(e) => setFormBefore(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 p-2 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        After Spec
                      </label>
                      <textarea
                        rows={4}
                        value={formAfter}
                        onChange={(e) => setFormAfter(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 p-2 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void runImpactAnalysis()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {isAnalyzing ? "영향 분석 중..." : "영향 분석 실행 (Impact Engine)"}
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Impact Analysis Result */}
            <div className="space-y-4 lg:col-span-7">
              {activeProposal && (
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-teal-700" />
                        <span className="text-xs font-semibold text-teal-800">
                          영향 분석 결과 · {activeProposal.authorLabel}
                        </span>
                      </div>
                      <h2 className="mt-1 text-base font-bold text-slate-900">
                        {activeProposal.title}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        {activeProposal.rationale}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        activeProposal.approvalStatus === "approved"
                          ? "bg-emerald-100 text-emerald-800"
                          : activeProposal.approvalStatus === "changes_requested"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {activeProposal.approvalStatus === "approved"
                        ? "최종 승인됨"
                        : activeProposal.approvalStatus === "changes_requested"
                          ? "수정 요청됨"
                          : "검토·승인 대기"}
                    </span>
                  </div>

                  {/* Impacted Agents Grid */}
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {activeProposal.impacts.map((imp) => (
                      <div
                        key={imp.agentId}
                        className={`rounded-lg border p-3.5 ${
                          imp.severity === "breaking"
                            ? "border-rose-200 bg-rose-50/50"
                            : imp.severity === "moderate"
                              ? "border-amber-200 bg-amber-50/50"
                              : "border-emerald-200 bg-emerald-50/40"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">
                            {imp.agentName}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              imp.severity === "breaking"
                                ? "bg-rose-100 text-rose-800"
                                : imp.severity === "moderate"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {imp.severity === "safe" ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" /> 영향 없음
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="h-3 w-3" />{" "}
                                {imp.severity === "breaking"
                                  ? "필수 수정"
                                  : "확인 권장"}
                              </>
                            )}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-slate-700">{imp.reason}</p>
                        <p className="mt-1.5 text-[11px] font-medium text-slate-600">
                          → {imp.suggestedAction}
                        </p>
                        {imp.matchedSignals.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {imp.matchedSignals.map((sig) => (
                              <span
                                key={sig}
                                className="rounded bg-white/80 px-1.5 py-0.5 text-[10px] text-slate-600 border border-slate-200"
                              >
                                {sig}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "inbox" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedAgentFilter("all")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  selectedAgentFilter === "all"
                    ? "bg-teal-700 text-white"
                    : "bg-white border border-slate-200 text-slate-600"
                }`}
              >
                전체 ({allInboxItems.length})
              </button>
              {agents.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedAgentFilter(a.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    selectedAgentFilter === a.id
                      ? "bg-teal-700 text-white"
                      : "bg-white border border-slate-200 text-slate-600"
                  }`}
                >
                  {a.name}
                </button>
              ))}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {filteredInboxItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {item.targetAgentName}
                    </span>
                    <span className="text-xs font-semibold text-teal-800">
                      {item.status === "unread"
                        ? "미확인"
                        : item.status === "accepted"
                          ? "수정 진행 중"
                          : item.status === "disputed"
                            ? "이의 제기"
                            : "검증 완료"}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-slate-900">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">{item.summary}</p>
                  <ul className="mt-2 space-y-1 text-xs text-slate-700">
                    {item.actionChecklist.map((step) => (
                      <li key={step}>• {step}</li>
                    ))}
                  </ul>
                  {item.verificationReport && (
                    <p className="mt-2 rounded bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
                      {item.verificationReport}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => updateInboxStatus(item.id, "accepted")}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100"
                    >
                      수락 (Accept)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateInboxStatus(item.id, "completed")}
                      className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      수정 & 검증 완료 보고
                    </button>
                    <button
                      type="button"
                      onClick={() => updateInboxStatus(item.id, "disputed")}
                      className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      이의 제기
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "dashboard" && (
          <div className="space-y-4">
            {proposals.map((prop) => {
              const impacted = prop.impacts.filter((i) => i.severity !== "safe");
              const completedCount = prop.inboxItems.filter(
                (i) => i.status === "completed"
              ).length;
              return (
                <div
                  key={prop.id}
                  className="rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <GitBranch className="h-3.5 w-3.5" />
                        <span>{prop.authorLabel}</span>
                        <span>•</span>
                        <span>영향 모듈 {impacted.length}건</span>
                        <span>•</span>
                        <span>
                          검증 완료 {completedCount}/{prop.inboxItems.length}
                        </span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900">
                        {prop.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateProposalApproval(prop.id, "approved")
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        최종 승인
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateProposalApproval(prop.id, "changes_requested")
                        }
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        보완 요청
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeTab === "memory" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-4">
              <h2 className="text-sm font-bold text-slate-900">
                새 공유 결정 등록
              </h2>
              <div className="mt-3 space-y-2.5">
                <input
                  placeholder="결정 제목 (예: 에러 응답 포맷)"
                  value={newDecisionTitle}
                  onChange={(e) => setNewDecisionTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
                <textarea
                  rows={3}
                  placeholder="팀과 에이전트가 따를 규칙..."
                  value={newDecisionRule}
                  onChange={(e) => setNewDecisionRule(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 p-2 text-xs"
                />
                <button
                  type="button"
                  onClick={addDecision}
                  className="w-full rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Shared Memory에 추가
                </button>
              </div>
            </div>
            <div className="space-y-3 lg:col-span-8">
              {decisions.map((dec) => (
                <div
                  key={dec.id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {dec.title}
                    </h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      v{dec.version} · {dec.author}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-medium text-teal-800">
                    {dec.rule}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    이유: {dec.rationale}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "contracts" && (
          <div className="space-y-4">
            {contracts.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">{c.name}</h3>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                    {c.version}
                  </span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="mb-1 text-xs font-semibold text-slate-500">
                      Before
                    </p>
                    <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
                      {c.schemaBefore}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-semibold text-teal-700">
                      After
                    </p>
                    <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-emerald-300">
                      {c.schemaAfter}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

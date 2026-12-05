"use client";

import { useEffect, useMemo, useState } from "react";
import {
  INITIAL_AGENTS,
  INITIAL_CONTRACTS,
  INITIAL_SHARED_DECISIONS,
  INITIAL_TASKS,
} from "@/data/seed";
import { analyzeChangeImpact } from "@/lib/impact-engine";
import type { ApprovalStatus, ChangeProposal, SharedDecision } from "@/types/commonground";
import AgentInboxPanel from "./workspace/AgentInboxPanel";
import ContractRegistryPanel from "./workspace/ContractRegistryPanel";
import { buildAgentsMarkdown, copyAndDownload } from "./workspace/exporters";
import HumanDashboardPanel from "./workspace/HumanDashboardPanel";
import ImpactGraphPanel from "./workspace/ImpactGraphPanel";
import type { InboxPatch } from "./workspace/InboxItemCard";
import MetricsHeader from "./workspace/MetricsHeader";
import { patchInboxItem, setProposalApproval, upsertDecision } from "./workspace/mutations";
import ProposalComposer from "./workspace/ProposalComposer";
import SharedMemoryPanel, { type DecisionDraft } from "./workspace/SharedMemoryPanel";
import {
  STORAGE_KEY,
  computeMetrics,
  createInitialProposal,
  type AnalysisSource,
  type ProposalDraft,
  type TabKey,
} from "./workspace/shared";

const agents = INITIAL_AGENTS;
const contracts = INITIAL_CONTRACTS;

export default function CommonGroundWorkspace() {
  const [activeTab, setActiveTab] = useState<TabKey>("impact");
  const [decisions, setDecisions] = useState<SharedDecision[]>(INITIAL_SHARED_DECISIONS);
  const [proposals, setProposals] = useState<ChangeProposal[]>(() => [createInitialProposal()]);
  const [selectedProposalId, setSelectedProposalId] = useState("prop-initial-user-api");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [lastSource, setLastSource] = useState<AnalysisSource | null>(null);
  const [exportLabel, setExportLabel] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Restore after mount (SSR renders deterministic seed state → no hydration mismatch).
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as {
            proposals?: ChangeProposal[];
            decisions?: SharedDecision[];
          };
          if (Array.isArray(parsed.proposals) && parsed.proposals.length > 0) {
            setProposals(parsed.proposals);
            setSelectedProposalId(parsed.proposals[0].id);
          }
          if (Array.isArray(parsed.decisions) && parsed.decisions.length > 0) {
            setDecisions(parsed.decisions);
          }
        }
      } catch {
        // Ignore malformed localStorage
      }
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Persist only after restore, so the seed state never overwrites saved work.
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ proposals, decisions }));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, proposals, decisions]);

  const activeProposal = useMemo(
    () => proposals.find((p) => p.id === selectedProposalId) ?? proposals[0] ?? null,
    [proposals, selectedProposalId]
  );
  const allInboxItems = useMemo(() => proposals.flatMap((p) => p.inboxItems), [proposals]);
  const metrics = useMemo(() => computeMetrics(proposals), [proposals]);

  function pushProposal(proposal: ChangeProposal, source: AnalysisSource) {
    setProposals((prev) => [proposal, ...prev.filter((p) => p.id !== proposal.id)]);
    setSelectedProposalId(proposal.id);
    setLastSource(source);
  }

  async function runImpactAnalysis(draft: ProposalDraft) {
    setIsAnalyzing(true);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, decisions }),
      });
      if (res.ok) {
        const data = (await res.json()) as { proposal?: ChangeProposal };
        if (data.proposal?.id && Array.isArray(data.proposal.impacts)) {
          pushProposal(data.proposal, "server");
          return;
        }
      }
    } catch {
      // Network/API failure → graceful client-side fallback below
    } finally {
      setIsAnalyzing(false);
    }
    const fallback = analyzeChangeImpact({
      ...draft,
      agents,
      tasks: INITIAL_TASKS,
      contracts,
      decisions,
    });
    pushProposal(fallback, "client-fallback");
  }

  function updateInboxItem(itemId: string, patch: InboxPatch) {
    const updatedAt = new Date().toISOString();
    setProposals((prev) => patchInboxItem(prev, itemId, patch, updatedAt));
  }

  function setApproval(proposalId: string, status: ApprovalStatus) {
    setProposals((prev) => setProposalApproval(prev, proposalId, status));
  }

  function addDecision(draft: DecisionDraft) {
    const now = new Date();
    setDecisions((prev) => upsertDecision(prev, draft, now));
  }

  async function handleExportAgentsMd() {
    const copied = await copyAndDownload(
      "AGENTS.md",
      buildAgentsMarkdown(decisions, contracts),
      "text/markdown"
    );
    setExportLabel(copied ? "AGENTS.md 복사 완료" : "AGENTS.md 다운로드 완료");
    setTimeout(() => setExportLabel(null), 2000);
  }

  function handleReset() {
    const initial = createInitialProposal();
    setProposals([initial]);
    setSelectedProposalId(initial.id);
    setDecisions(INITIAL_SHARED_DECISIONS);
    setLastSource(null);
    setActiveTab("impact");
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage unavailable
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <MetricsHeader
        activeTab={activeTab}
        onTabChange={setActiveTab}
        metrics={metrics}
        exportLabel={exportLabel}
        onExportAgentsMd={() => void handleExportAgentsMd()}
        onReset={handleReset}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {activeTab === "impact" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <ProposalComposer
                agents={agents}
                isAnalyzing={isAnalyzing}
                lastSource={lastSource}
                activeProposal={activeProposal}
                onAnalyze={(draft) => void runImpactAnalysis(draft)}
              />
            </div>
            <div className="min-w-0 lg:col-span-7">
              {activeProposal && (
                <ImpactGraphPanel
                  key={activeProposal.id}
                  proposal={activeProposal}
                  proposals={proposals}
                  contracts={contracts}
                  onSelectProposal={setSelectedProposalId}
                  onOpenInbox={() => setActiveTab("inbox")}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === "inbox" && (
          <AgentInboxPanel agents={agents} items={allInboxItems} onUpdateItem={updateInboxItem} />
        )}

        {activeTab === "dashboard" && activeProposal && (
          <HumanDashboardPanel
            proposal={activeProposal}
            proposals={proposals}
            onSelectProposal={setSelectedProposalId}
            onSetApproval={setApproval}
          />
        )}

        {activeTab === "memory" && (
          <SharedMemoryPanel decisions={decisions} contracts={contracts} onAddDecision={addDecision} />
        )}

        {activeTab === "contracts" && <ContractRegistryPanel contracts={contracts} agents={agents} />}
      </main>

      <footer className="border-t border-slate-200 bg-white py-3 text-center text-[11px] text-slate-400">
        CommonGround · Team 34 · 2026 DevFest AFK — 로그인 없이 바로 체험 가능 (로컬 저장)
      </footer>
    </div>
  );
}

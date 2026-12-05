"use client";

import { useState } from "react";
import { Cpu, Loader2, Play, Sparkles, Zap } from "lucide-react";
import { SCENARIO_PRESETS } from "@/data/seed";
import type { Agent, ChangeProposal, ScenarioPreset } from "@/types/commonground";
import { CATEGORY_LABEL, type AnalysisSource, type ProposalDraft } from "./shared";

interface ProposalComposerProps {
  agents: Agent[];
  isAnalyzing: boolean;
  lastSource: AnalysisSource | null;
  activeProposal: ChangeProposal | null;
  onAnalyze: (draft: ProposalDraft) => void;
}

const INPUT_CLS =
  "mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20";

function draftFromPreset(preset: ScenarioPreset): ProposalDraft {
  return {
    title: preset.title,
    authorAgentId: preset.authorAgentId,
    category: preset.category,
    rationale: preset.rationale,
    targetContractId: preset.targetContractId,
    beforeSpec: preset.beforeSpec,
    afterSpec: preset.afterSpec,
  };
}

export default function ProposalComposer({
  agents,
  isAnalyzing,
  lastSource,
  activeProposal,
  onAnalyze,
}: ProposalComposerProps) {
  const [draft, setDraft] = useState<ProposalDraft>(() => draftFromPreset(SCENARIO_PRESETS[0]));
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof ProposalDraft>(key: K, value: ProposalDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setActivePresetId(null);
  }

  function runPreset(preset: ScenarioPreset) {
    const next = draftFromPreset(preset);
    setDraft(next);
    setActivePresetId(preset.id);
    setError(null);
    onAnalyze(next);
  }

  function submit() {
    if (!draft.title.trim() || !draft.afterSpec.trim()) {
      setError("변경 제목과 After Spec을 입력해주세요.");
      return;
    }
    setError(null);
    onAnalyze({
      ...draft,
      targetContractId:
        draft.category === "api_contract"
          ? (draft.targetContractId ?? "contract-user-api")
          : undefined,
    });
  }

  const mode = activeProposal?.analysisMode;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Zap className="h-4 w-4 text-amber-500" /> 1-Click 시나리오 프리셋
          </h2>
          <span className="text-[11px] text-slate-400">클릭 즉시 영향 분석</span>
        </div>
        <div className="mt-3 grid gap-2">
          {SCENARIO_PRESETS.map((preset, idx) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`preset-${idx}`}
              disabled={isAnalyzing}
              onClick={() => runPreset(preset)}
              className={`group rounded-lg border p-3 text-left transition disabled:cursor-wait disabled:opacity-70 ${
                activePresetId === preset.id
                  ? "border-teal-500 bg-teal-50/70 ring-2 ring-teal-500/20"
                  : "border-slate-200 bg-slate-50 hover:border-teal-400 hover:bg-teal-50/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded bg-teal-100 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                  {preset.badge}
                </span>
                <Play className="h-3.5 w-3.5 text-slate-300 group-hover:text-teal-600" />
              </div>
              <p className="mt-1.5 text-xs font-semibold text-slate-900">{preset.title}</p>
              <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{preset.rationale}</p>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-bold text-slate-900">직접 변경 제안 등록 (Propose Change)</h2>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="block text-xs font-medium text-slate-600">
            변경 제목
            <input
              data-testid="proposal-title"
              value={draft.title}
              onChange={(e) => update("title", e.target.value)}
              className={INPUT_CLS}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-slate-600">
              제안 주체
              <select
                data-testid="proposal-author"
                value={draft.authorAgentId}
                onChange={(e) => update("authorAgentId", e.target.value)}
                className={INPUT_CLS}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">
              변경 유형
              <select
                data-testid="proposal-category"
                value={draft.category}
                onChange={(e) => update("category", e.target.value as ChangeProposal["category"])}
                className={INPUT_CLS}
              >
                {(Object.keys(CATEGORY_LABEL) as ChangeProposal["category"][]).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-600">
            변경 이유 (Intent)
            <input
              data-testid="proposal-rationale"
              value={draft.rationale}
              onChange={(e) => update("rationale", e.target.value)}
              className={INPUT_CLS}
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-600">
              Before Spec
              <textarea
                data-testid="proposal-before"
                rows={5}
                value={draft.beforeSpec}
                onChange={(e) => update("beforeSpec", e.target.value)}
                className={`${INPUT_CLS} font-mono text-[11px]`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              After Spec
              <textarea
                data-testid="proposal-after"
                rows={5}
                value={draft.afterSpec}
                onChange={(e) => update("afterSpec", e.target.value)}
                className={`${INPUT_CLS} font-mono text-[11px]`}
              />
            </label>
          </div>
          {error && (
            <p role="alert" data-testid="proposal-error" className="text-xs font-medium text-rose-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            data-testid="proposal-submit"
            disabled={isAnalyzing}
            aria-busy={isAnalyzing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60"
          >
            {isAnalyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {isAnalyzing ? "영향 분석 중..." : "영향 분석 실행 (Impact Engine)"}
          </button>
        </form>

        <div
          data-testid="analysis-mode-badge"
          className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500"
        >
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-700">
            {mode === "gemini-hybrid" ? (
              <Sparkles className="h-3 w-3 text-violet-600" />
            ) : (
              <Cpu className="h-3 w-3 text-teal-700" />
            )}
            {mode === "gemini-hybrid" ? "Gemini + Hybrid Engine" : "Deterministic Hybrid Engine"}
          </span>
          <span className="rounded-full border border-slate-200 px-2 py-0.5">
            {lastSource === "client-fallback"
              ? "오프라인 클라이언트 분석 (fallback)"
              : lastSource === "server"
                ? "서버 /api/analyze"
                : "로컬 시드 분석"}
          </span>
        </div>
      </section>
    </div>
  );
}

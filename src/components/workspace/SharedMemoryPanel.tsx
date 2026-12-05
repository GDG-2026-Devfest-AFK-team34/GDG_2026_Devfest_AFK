"use client";

import { useState } from "react";
import { Braces, Download, FileText, Layers, Plus } from "lucide-react";
import type { AgentRole, Contract, SharedDecision } from "@/types/commonground";
import { buildAgentsMarkdown, buildMcpToolsJson, copyAndDownload } from "./exporters";
import { ROLE_LABEL } from "./shared";

export interface DecisionDraft {
  title: string;
  rule: string;
  rationale: string;
  affectedRoles: AgentRole[];
}

interface SharedMemoryPanelProps {
  decisions: SharedDecision[];
  contracts: Contract[];
  onAddDecision: (draft: DecisionDraft) => void;
}

const ROLES = Object.keys(ROLE_LABEL) as AgentRole[];
const INPUT_CLS =
  "w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none";

export default function SharedMemoryPanel({ decisions, contracts, onAddDecision }: SharedMemoryPanelProps) {
  const [title, setTitle] = useState("");
  const [rule, setRule] = useState("");
  const [rationale, setRationale] = useState("");
  const [roles, setRoles] = useState<AgentRole[]>(["frontend", "backend", "testing"]);
  const [notice, setNotice] = useState<string | null>(null);

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 2200);
  }

  function submit() {
    if (!title.trim() || !rule.trim()) {
      flash("결정 제목과 규칙을 입력해주세요.");
      return;
    }
    onAddDecision({ title: title.trim(), rule: rule.trim(), rationale: rationale.trim(), affectedRoles: roles });
    setTitle("");
    setRule("");
    setRationale("");
    flash("Shared Memory에 기록했습니다. 다음 영향 분석부터 반영됩니다.");
  }

  async function exportFile(kind: "md" | "mcp") {
    const copied =
      kind === "md"
        ? await copyAndDownload("AGENTS.md", buildAgentsMarkdown(decisions, contracts), "text/markdown")
        : await copyAndDownload("commonground-mcp-tools.json", buildMcpToolsJson(), "application/json");
    const name = kind === "md" ? "AGENTS.md" : "MCP 7-Tool JSON";
    flash(copied ? `${name} 복사 & 다운로드 완료` : `${name} 다운로드 완료`);
  }

  return (
    <section data-testid="memory-panel" className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Plus className="h-4 w-4 text-teal-700" /> 새 공유 결정 등록
          </h2>
          <form
            className="mt-3 space-y-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input data-testid="decision-title" placeholder="결정 제목 (예: 에러 응답 포맷)" value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT_CLS} />
            <textarea data-testid="decision-rule" rows={3} placeholder="팀과 에이전트가 따를 규칙..." value={rule} onChange={(e) => setRule(e.target.value)} className={INPUT_CLS} />
            <input data-testid="decision-rationale" placeholder="이유 (선택)" value={rationale} onChange={(e) => setRationale(e.target.value)} className={INPUT_CLS} />
            <div className="flex flex-wrap gap-1.5">
              {ROLES.map((role) => {
                const on = roles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={on}
                    data-testid={`decision-role-${role}`}
                    onClick={() => setRoles((prev) => (on ? prev.filter((r) => r !== role) : [...prev, role]))}
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? "bg-teal-700 text-white" : "border border-slate-200 text-slate-500"}`}
                  >
                    {ROLE_LABEL[role]}
                  </button>
                );
              })}
            </div>
            <button type="submit" data-testid="decision-submit" className="w-full rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800">
              Shared Memory에 추가
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">에이전트 컨텍스트 내보내기</h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Claude Code·Codex·Cursor 등 모든 에이전트가 같은 의도를 읽도록 1-click 복사 & 다운로드.
          </p>
          <div className="mt-3 grid gap-2">
            <button type="button" data-testid="memory-export-agents-md" onClick={() => void exportFile("md")} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <FileText className="h-3.5 w-3.5" /> AGENTS.md 복사 & 다운로드
              <Download className="h-3 w-3 text-slate-400" />
            </button>
            <button type="button" data-testid="export-mcp-json" onClick={() => void exportFile("mcp")} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <Braces className="h-3.5 w-3.5" /> MCP 7-Tool JSON 복사 & 다운로드
              <Download className="h-3 w-3 text-slate-400" />
            </button>
          </div>
        </div>
        {notice && (
          <p role="status" data-testid="memory-notice" className="rounded-lg bg-teal-50 px-3 py-2 text-xs font-medium text-teal-800">
            {notice}
          </p>
        )}
      </div>

      <div className="space-y-3 lg:col-span-8">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Layers className="h-4 w-4 text-teal-700" /> 버전 관리되는 공유 결정 ({decisions.length})
        </h2>
        {decisions.map((dec) => (
          <article key={dec.id} data-testid={`decision-${dec.id}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">{dec.title}</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                v{dec.version} · {dec.author}
              </span>
            </div>
            <p className="mt-1.5 text-xs font-medium text-teal-800">{dec.rule}</p>
            <p className="mt-1 text-xs text-slate-500">이유: {dec.rationale}</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {dec.affectedRoles.map((r) => (
                <span key={r} className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
                  {ROLE_LABEL[r]}
                </span>
              ))}
              {dec.tags.map((t) => (
                <span key={t} className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                  #{t}
                </span>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

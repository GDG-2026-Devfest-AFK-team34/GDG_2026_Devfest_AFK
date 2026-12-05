import { FileCode2, Users } from "lucide-react";
import type { Agent, Contract } from "@/types/commonground";
import SpecDiff from "./SpecDiff";
import { ROLE_LABEL } from "./shared";

interface ContractRegistryPanelProps {
  contracts: Contract[];
  agents: Agent[];
}

export default function ContractRegistryPanel({ contracts, agents }: ContractRegistryPanelProps) {
  const agentById = (id: string) => agents.find((a) => a.id === id);

  return (
    <section data-testid="contracts-panel" className="space-y-4">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <FileCode2 className="h-4 w-4 text-teal-700" /> API · 정책 계약 레지스트리
        </h2>
        <p className="text-xs text-slate-500">
          계약 소유자와 소비자를 명시해, 스키마 변경 시 누가 깨지는지 즉시 추적합니다.
        </p>
      </div>

      {contracts.map((c) => {
        const owner = agentById(c.ownerAgentId);
        return (
          <article
            key={c.id}
            data-testid={`contract-${c.id}`}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 break-words text-sm font-bold text-slate-900">{c.name}</h3>
              <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                {c.version}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-slate-500">소유</span>
              <span className="rounded-full bg-slate-900 px-2 py-0.5 font-semibold text-white">
                {owner?.name ?? c.ownerAgentId}
              </span>
              <span className="ml-2 inline-flex items-center gap-1 font-semibold text-slate-500">
                <Users className="h-3 w-3" /> 소비자
              </span>
              {c.consumerAgentIds.map((id) => {
                const agent = agentById(id);
                return (
                  <span
                    key={id}
                    data-testid={`contract-consumer-${id}`}
                    className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800"
                  >
                    {agent ? `${agent.name} · ${ROLE_LABEL[agent.role]}` : id}
                  </span>
                );
              })}
            </div>

            <div className="mt-3">
              <SpecDiff before={c.schemaBefore} after={c.schemaAfter} testId={`contract-diff-${c.id}`} />
            </div>

            <div className="mt-3 flex flex-wrap gap-1">
              <span className="text-[11px] font-semibold text-slate-500">현재 필드:</span>
              {c.fields.map((f) => (
                <code key={f} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                  {f}
                </code>
              ))}
            </div>
          </article>
        );
      })}
    </section>
  );
}

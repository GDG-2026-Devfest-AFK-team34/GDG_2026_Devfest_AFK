"use client";

import { useState } from "react";
import { Inbox } from "lucide-react";
import type { Agent, AgentRole, InboxItem } from "@/types/commonground";
import InboxItemCard, { type InboxPatch } from "./InboxItemCard";
import { ROLE_LABEL } from "./shared";

interface AgentInboxPanelProps {
  agents: Agent[];
  items: InboxItem[];
  onUpdateItem: (itemId: string, patch: InboxPatch) => void;
}

type Filter = "all" | AgentRole;

export default function AgentInboxPanel({ agents, items, onUpdateItem }: AgentInboxPanelProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const visible = filter === "all" ? items : items.filter((i) => i.role === filter);
  const unreadFor = (role: Filter) =>
    items.filter((i) => i.status === "unread" && (role === "all" || i.role === role)).length;

  const pills: { id: Filter; label: string; total: number }[] = [
    { id: "all", label: "전체", total: items.length },
    ...agents.map((a) => ({
      id: a.role as Filter,
      label: a.name,
      total: items.filter((i) => i.role === a.role).length,
    })),
  ];

  return (
    <section data-testid="inbox-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Inbox className="h-4 w-4 text-teal-700" /> 에이전트 인박스
          </h2>
          <p className="text-xs text-slate-500">
            영향받은 에이전트에게만 수정 요청이 자동 전달됩니다 — 수락 → 수정 → 검증 완료 보고.
          </p>
        </div>
      </div>

      <div role="tablist" aria-label="역할 필터" className="flex flex-wrap gap-2">
        {pills.map((pill) => {
          const active = filter === pill.id;
          const unread = unreadFor(pill.id);
          return (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`inbox-filter-${pill.id}`}
              onClick={() => setFilter(pill.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-teal-700 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
              }`}
            >
              {pill.id === "all" ? pill.label : ROLE_LABEL[pill.id]}
              <span className={active ? "text-teal-100" : "text-slate-400"}>{pill.total}</span>
              {unread > 0 && (
                <span className="rounded-full bg-rose-600 px-1.5 text-[10px] leading-4 text-white">
                  {unread}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <div
          data-testid="inbox-empty"
          className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500"
        >
          이 역할에 전달된 수정 요청이 없습니다. 영향 분석 탭에서 프리셋을 실행해 보세요.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {visible.map((item) => (
            <InboxItemCard key={item.id} item={item} onUpdate={onUpdateItem} />
          ))}
        </div>
      )}
    </section>
  );
}

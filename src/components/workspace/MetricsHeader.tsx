import {
  Activity,
  AlertTriangle,
  Clock,
  FileCode2,
  FileText,
  Inbox,
  Layers,
  MessageSquareOff,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import type { TabKey, WorkspaceMetrics } from "./shared";

interface MetricsHeaderProps {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  metrics: WorkspaceMetrics;
  exportLabel?: string | null;
  onExportAgentsMd: () => void;
  onReset: () => void;
}

const TABS = [
  { id: "impact", label: "영향 분석", sub: "Impact Graph", icon: Activity },
  { id: "inbox", label: "에이전트 인박스", sub: "Agent Inbox", icon: Inbox },
  { id: "dashboard", label: "승인 관제", sub: "Human Dashboard", icon: UserCheck },
  { id: "memory", label: "공유 기억", sub: "Shared Memory", icon: Layers },
  { id: "contracts", label: "API 계약", sub: "Contracts", icon: FileCode2 },
] as const;

export default function MetricsHeader({
  activeTab,
  onTabChange,
  metrics,
  exportLabel,
  onExportAgentsMd,
  onReset,
}: MetricsHeaderProps) {
  const kpis = [
    {
      id: "breaking",
      label: "사전 차단한 Breaking Change",
      value: `${metrics.breakingCount}건`,
      hint: `영향 모듈 총 ${metrics.caughtImpacts}건 감지`,
      icon: AlertTriangle,
      tone: "text-rose-700",
    },
    {
      id: "messages",
      label: "절감된 조율 메시지",
      value: `${metrics.savedMessages}회`,
      hint: "Slack·DM 핑퐁 대체",
      icon: MessageSquareOff,
      tone: "text-slate-900",
    },
    {
      id: "minutes",
      label: "예상 절약 시간",
      value: `${metrics.savedMinutes}분`,
      hint: "영향 1건당 18분 · 검증 1건당 10분",
      icon: Clock,
      tone: "text-emerald-700",
    },
    {
      id: "verified",
      label: "에이전트 검증 완료",
      value: `${metrics.completedInbox} / ${metrics.totalInbox}`,
      hint: `최종 승인 ${metrics.approvedCount}건`,
      icon: ShieldCheck,
      tone: "text-teal-700",
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-teal-800 text-sm font-bold text-white shadow-sm">
              CG
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h1 className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  CommonGround
                </h1>
                <span className="hidden rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 sm:inline">
                  Team 34 · Intent Sync
                </span>
              </div>
              <p className="truncate text-xs text-slate-500" data-testid="brand-tagline">
                Git synchronizes code. CommonGround synchronizes intent.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              data-testid="export-agents-md"
              onClick={onExportAgentsMd}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:px-3"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{exportLabel ?? "AGENTS.md"}</span>
              {!exportLabel && <span className="hidden sm:inline">내보내기</span>}
            </button>
            <button
              type="button"
              data-testid="reset-workspace"
              onClick={onReset}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 sm:px-3"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>초기화</span>
            </button>
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="CommonGround 작업 영역"
          className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6"
        >
          {TABS.map(({ id, label, sub, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`tab-${id}`}
                onClick={() => onTabChange(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
                  active
                    ? "border-teal-700 text-teal-800"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
                <span className="hidden font-normal text-slate-400 lg:inline">· {sub}</span>
                {id === "inbox" && metrics.unreadInbox > 0 && (
                  <span
                    data-testid="inbox-unread-badge"
                    className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white"
                  >
                    {metrics.unreadInbox}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <section
        aria-label="생산성 ROI 지표"
        className="mx-auto w-full max-w-7xl px-4 pt-5 sm:px-6"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis.map(({ id, label, value, hint, icon: Icon, tone }) => (
            <div
              key={id}
              data-testid={`metric-${id}`}
              className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Icon className="h-3.5 w-3.5" />
                <span className="truncate">{label}</span>
              </div>
              <p className={`mt-1 text-xl font-bold tabular-nums sm:text-2xl ${tone}`}>{value}</p>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">{hint}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

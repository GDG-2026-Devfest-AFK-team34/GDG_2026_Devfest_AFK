import {
  INITIAL_AGENTS,
  INITIAL_CONTRACTS,
  INITIAL_SHARED_DECISIONS,
  INITIAL_TASKS,
  SCENARIO_PRESETS,
} from "@/data/seed";
import { analyzeChangeImpact } from "@/lib/impact-engine";
import type {
  AgentRole,
  ApprovalStatus,
  ChangeProposal,
  ImpactSeverity,
  InboxItemStatus,
} from "@/types/commonground";

export type TabKey = "impact" | "inbox" | "dashboard" | "memory" | "contracts";

export const STORAGE_KEY = "commonground-workspace-v1";

export type AnalysisSource = "server" | "client-fallback";

export interface ProposalDraft {
  title: string;
  authorAgentId: string;
  category: ChangeProposal["category"];
  rationale: string;
  targetContractId?: string;
  beforeSpec: string;
  afterSpec: string;
}

export interface WorkspaceMetrics {
  breakingCount: number;
  caughtImpacts: number;
  completedInbox: number;
  totalInbox: number;
  unreadInbox: number;
  approvedCount: number;
  savedMessages: number;
  savedMinutes: number;
}

/** Deterministic seed proposal (fixed id + timestamp → no hydration drift). */
export function createInitialProposal(): ChangeProposal {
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

export function computeMetrics(proposals: ChangeProposal[]): WorkspaceMetrics {
  const inbox = proposals.flatMap((p) => p.inboxItems);
  const impacts = proposals.flatMap((p) => p.impacts);
  const caughtImpacts = impacts.filter((i) => i.severity !== "safe").length;
  const breakingCount = impacts.filter((i) => i.severity === "breaking").length;
  const completedInbox = inbox.filter((i) => i.status === "completed").length;
  return {
    breakingCount,
    caughtImpacts,
    completedInbox,
    totalInbox: inbox.length,
    unreadInbox: inbox.filter((i) => i.status === "unread").length,
    approvedCount: proposals.filter((p) => p.approvalStatus === "approved").length,
    savedMessages: caughtImpacts * 4 + completedInbox * 2,
    savedMinutes: caughtImpacts * 18 + completedInbox * 10,
  };
}

export const ROLE_LABEL: Record<AgentRole, string> = {
  frontend: "Frontend",
  backend: "Backend",
  database: "Database",
  auth: "Auth",
  testing: "Testing",
};

export const CATEGORY_LABEL: Record<ChangeProposal["category"], string> = {
  api_contract: "API 계약 변경",
  product_policy: "기획/요금제 정책",
  shared_decision: "공유 규칙/인증",
};

export const SEVERITY_STYLE: Record<
  ImpactSeverity,
  { card: string; badge: string; label: string; stroke: string; fill: string }
> = {
  breaking: {
    card: "border-rose-200 bg-rose-50/60",
    badge: "bg-rose-100 text-rose-800",
    label: "필수 수정",
    stroke: "#e11d48",
    fill: "#fff1f2",
  },
  moderate: {
    card: "border-amber-200 bg-amber-50/60",
    badge: "bg-amber-100 text-amber-800",
    label: "확인 권장",
    stroke: "#d97706",
    fill: "#fffbeb",
  },
  safe: {
    card: "border-emerald-200 bg-emerald-50/40",
    badge: "bg-emerald-100 text-emerald-800",
    label: "영향 없음",
    stroke: "#6ee7b7",
    fill: "#f0fdf4",
  },
};

export const INBOX_STATUS_LABEL: Record<InboxItemStatus, { label: string; cls: string }> = {
  unread: { label: "미확인", cls: "bg-sky-100 text-sky-800" },
  accepted: { label: "수정 진행 중", cls: "bg-amber-100 text-amber-800" },
  disputed: { label: "이의 제기", cls: "bg-rose-100 text-rose-800" },
  completed: { label: "검증 완료", cls: "bg-emerald-100 text-emerald-800" },
};

export const APPROVAL_LABEL: Record<ApprovalStatus, { label: string; cls: string }> = {
  pending: { label: "검토·승인 대기", cls: "bg-amber-100 text-amber-800" },
  approved: { label: "최종 승인됨", cls: "bg-emerald-100 text-emerald-800" },
  changes_requested: { label: "수정 요청됨", cls: "bg-rose-100 text-rose-800" },
};

/** Set-based line diff: marks lines only present on one side. */
export function lineDiff(before: string, after: string) {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const afterTexts = new Set(afterLines.map((l) => l.trim()));
  const beforeTexts = new Set(beforeLines.map((l) => l.trim()));
  return {
    before: beforeLines.map((text) => ({ text, changed: !afterTexts.has(text.trim()) })),
    after: afterLines.map((text) => ({ text, changed: !beforeTexts.has(text.trim()) })),
  };
}

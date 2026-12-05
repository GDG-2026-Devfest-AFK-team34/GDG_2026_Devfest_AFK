import type { ApprovalStatus, ChangeProposal, SharedDecision } from "@/types/commonground";
import type { InboxPatch } from "./InboxItemCard";
import type { DecisionDraft } from "./SharedMemoryPanel";

/** Pure state transforms used by the workspace shell. */
export function patchInboxItem(
  proposals: ChangeProposal[],
  itemId: string,
  patch: InboxPatch,
  updatedAt: string
): ChangeProposal[] {
  return proposals.map((p) =>
    p.inboxItems.some((i) => i.id === itemId)
      ? {
          ...p,
          inboxItems: p.inboxItems.map((item) =>
            item.id === itemId ? { ...item, ...patch, updatedAt } : item
          ),
        }
      : p
  );
}

export function setProposalApproval(
  proposals: ChangeProposal[],
  proposalId: string,
  status: ApprovalStatus
): ChangeProposal[] {
  return proposals.map((p) => (p.id === proposalId ? { ...p, approvalStatus: status } : p));
}

/** Adds a decision, or bumps the version when the title already exists. */
export function upsertDecision(
  decisions: SharedDecision[],
  draft: DecisionDraft,
  now: Date
): SharedDecision[] {
  const existing = decisions.find((d) => d.title === draft.title);
  const next: SharedDecision = {
    id: existing?.id ?? `dec-${now.getTime()}`,
    version: existing ? existing.version + 1 : 1,
    title: draft.title,
    rule: draft.rule,
    rationale: draft.rationale || "대시보드에서 팀 합의 규칙으로 추가됨",
    author: "Human Lead",
    affectedRoles: draft.affectedRoles,
    tags: existing?.tags ?? ["TeamRule"],
    updatedAt: now.toISOString(),
  };
  return [next, ...decisions.filter((d) => d.id !== next.id)];
}

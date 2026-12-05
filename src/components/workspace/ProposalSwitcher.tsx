import type { ChangeProposal } from "@/types/commonground";

interface ProposalSwitcherProps {
  proposals: ChangeProposal[];
  selectedId: string;
  onSelect: (id: string) => void;
  testId?: string;
}

export default function ProposalSwitcher({
  proposals,
  selectedId,
  onSelect,
  testId = "proposal-select",
}: ProposalSwitcherProps) {
  if (proposals.length < 2) return null;
  return (
    <label className="flex min-w-0 items-center gap-2 text-[11px] font-medium text-slate-500">
      <span className="shrink-0">제안 기록 ({proposals.length})</span>
      <select
        data-testid={testId}
        value={selectedId}
        onChange={(e) => onSelect(e.target.value)}
        className="min-w-0 max-w-[16rem] truncate rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
      >
        {proposals.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
    </label>
  );
}

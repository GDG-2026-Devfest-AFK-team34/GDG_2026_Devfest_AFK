import type { Agent, ChangeProposal, Contract, SharedDecision, Task } from "@/types/commonground";
import {
  INITIAL_AGENTS,
  INITIAL_CONTRACTS,
  INITIAL_SHARED_DECISIONS,
  INITIAL_TASKS,
  SCENARIO_PRESETS,
} from "@/data/seed";
import { analyzeChangeImpact } from "@/lib/impact-engine";

/**
 * In-memory MCP state (per server instance). Zero external DB by design:
 * on Vercel each cold start begins from the seed + one demo proposal.
 */
export interface McpState {
  agents: Agent[];
  tasks: Task[];
  contracts: Contract[];
  decisions: SharedDecision[];
  proposals: ChangeProposal[];
  startedAt: string;
}

export const LIMITS = { agents: 50, tasks: 200, proposals: 50 } as const;

let state: McpState | null = null;

function seedState(): McpState {
  const preset = SCENARIO_PRESETS[0];
  const demo = analyzeChangeImpact({
    id: "prop-demo-user-api",
    timestamp: "2026-12-05T13:30:00.000Z",
    title: preset.title,
    authorAgentId: preset.authorAgentId,
    category: preset.category,
    rationale: preset.rationale,
    targetContractId: preset.targetContractId,
    beforeSpec: preset.beforeSpec,
    afterSpec: preset.afterSpec,
    agents: INITIAL_AGENTS,
    tasks: INITIAL_TASKS,
    contracts: INITIAL_CONTRACTS,
    decisions: INITIAL_SHARED_DECISIONS,
  });
  return {
    agents: INITIAL_AGENTS.map((a) => ({ ...a })),
    tasks: INITIAL_TASKS.map((t) => ({ ...t })),
    contracts: INITIAL_CONTRACTS.map((c) => ({ ...c })),
    decisions: INITIAL_SHARED_DECISIONS.map((d) => ({ ...d })),
    proposals: [demo],
    startedAt: new Date().toISOString(),
  };
}

export function getState(): McpState {
  if (!state) state = seedState();
  return state;
}

/** Keeps arrays bounded so a public endpoint cannot grow memory without limit. */
export function pushBounded<T>(list: T[], item: T, max: number, atFront = false): void {
  if (atFront) list.unshift(item);
  else list.push(item);
  while (list.length > max) {
    if (atFront) list.pop();
    else list.shift();
  }
}

export function findInboxItem(inboxItemId: string) {
  for (const proposal of getState().proposals) {
    const item = proposal.inboxItems.find((i) => i.id === inboxItemId);
    if (item) return { proposal, item };
  }
  return null;
}

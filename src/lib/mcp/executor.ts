import type { Agent, AgentRole, InboxItemStatus, Task } from "@/types/commonground";
import { analyzeChangeImpactWithAI, isGeminiConfigured } from "@/lib/gemini";
import { asCategory, str } from "@/lib/request-guards";
import { LIMITS, findInboxItem, getState, pushBounded } from "./store";
import { isToolName, MCP_TOOL_NAMES, type McpToolName } from "./tools";

export type ToolOutcome =
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; status: number; error: string };

type Args = Record<string, unknown>;
const ROLES: AgentRole[] = ["frontend", "backend", "database", "auth", "testing"];
const STATUSES: InboxItemStatus[] = ["unread", "accepted", "disputed", "completed"];
const fail = (status: number, error: string): ToolOutcome => ({ ok: false, status, error });
const ok = (result: Record<string, unknown>): ToolOutcome => ({ ok: true, result });
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 30) : []);
const shortId = () => globalThis.crypto.randomUUID().slice(0, 8);

function registerAgent(a: Args): ToolOutcome {
  const name = str(a.name, 80)?.trim();
  const role = a.role as AgentRole;
  if (!name || !ROLES.includes(role)) return fail(400, `name과 role(${ROLES.join("|")})이 필요합니다.`);
  const st = getState();
  if (st.agents.length >= LIMITS.agents) return fail(429, "에이전트 등록 한도에 도달했습니다.");
  const agent: Agent = {
    id: `agent-${role}-${shortId()}`,
    name,
    role,
    owner: str(a.owner, 80) ?? "MCP client",
    status: "active",
    subscribedPaths: strList(a.subscribedPaths),
    keywords: strList(a.keywords),
  };
  st.agents.push(agent);
  return ok({ agent, message: `${name} 등록 완료. get_context로 공유 메모리를 확인하세요.` });
}

function getContext(a: Args): ToolOutcome {
  const st = getState();
  const agentId = str(a.agentId, 100);
  const agent = agentId ? st.agents.find((x) => x.id === agentId) : undefined;
  if (agentId && !agent) return fail(404, `알 수 없는 agentId: ${agentId}`);
  const items = st.proposals.flatMap((p) => p.inboxItems).filter((i) => !agentId || i.targetAgentId === agentId);
  return ok({
    agent: agent ?? null,
    agents: st.agents.map(({ id, name, role, status }) => ({ id, name, role, status })),
    tasks: st.tasks.filter((t) => !agentId || t.agentId === agentId),
    sharedDecisions: st.decisions,
    contracts: st.contracts,
    inbox: { unread: items.filter((i) => i.status === "unread").length, total: items.length },
    engine: { geminiConfigured: isGeminiConfigured() },
  });
}

function registerTask(a: Args): ToolOutcome {
  const st = getState();
  const agentId = str(a.agentId, 100);
  const title = str(a.title, 200)?.trim();
  if (!agentId || !title) return fail(400, "agentId와 title이 필요합니다.");
  if (!st.agents.some((x) => x.id === agentId)) return fail(404, `알 수 없는 agentId: ${agentId}`);
  if (st.tasks.length >= LIMITS.tasks) return fail(429, "작업 등록 한도에 도달했습니다.");
  const task: Task = {
    id: `task-${shortId()}`,
    title,
    agentId,
    module: str(a.module, 120) ?? "",
    dependencies: strList(a.dependencies),
    status: "in_progress",
    keywords: strList(a.keywords),
  };
  st.tasks.push(task);
  return ok({ task });
}

async function proposeChange(a: Args): Promise<ToolOutcome> {
  const title = str(a.title, 300)?.trim();
  const afterSpec = str(a.afterSpec);
  if (!title || !afterSpec?.trim()) return fail(400, "title과 afterSpec이 필요합니다.");
  const st = getState();
  const proposal = await analyzeChangeImpactWithAI({
    id: `prop-${shortId()}`,
    title,
    authorAgentId: str(a.authorAgentId, 100) ?? "agent-be",
    category: asCategory(a.category) ?? "api_contract",
    rationale: str(a.rationale, 1000)?.trim() || "MCP propose_change",
    targetContractId: str(a.targetContractId, 100),
    beforeSpec: str(a.beforeSpec) ?? "",
    afterSpec,
    agents: st.agents,
    tasks: st.tasks,
    contracts: st.contracts,
    decisions: st.decisions,
  });
  pushBounded(st.proposals, proposal, LIMITS.proposals, true);
  return ok({
    proposalId: proposal.id,
    analysisMode: proposal.engineMode ?? "hybrid-deterministic",
    analysisNote: proposal.analysisNote,
    riskLevel: proposal.riskLevel,
    confidence: proposal.confidence,
    metrics: proposal.metrics,
    decisionConflicts: proposal.decisionConflicts,
    stakeholderNotes: proposal.stakeholderNotes,
    impacts: proposal.impacts.map(({ agentId, agentName, severity, confidence, reason, suggestedAction }) => ({
      agentId, agentName, severity, confidence, reason, suggestedAction,
    })),
    inboxItemIds: proposal.inboxItems.map((i) => i.id),
  });
}

function getInbox(a: Args): ToolOutcome {
  const agentId = str(a.agentId, 100);
  const status = STATUSES.includes(a.status as InboxItemStatus) ? (a.status as InboxItemStatus) : undefined;
  const items = getState().proposals.flatMap((p) =>
    p.inboxItems
      .filter((i) => (!agentId || i.targetAgentId === agentId) && (!status || i.status === status))
      .map((i) => {
        const impact = p.impacts.find((x) => x.agentId === i.targetAgentId);
        return { ...i, severity: impact?.severity, confidence: impact?.confidence, suggestedPatch: impact?.suggestedPatch };
      })
  );
  return ok({ agentId: agentId ?? null, count: items.length, items });
}

function respondToChange(a: Args): ToolOutcome {
  const id = str(a.inboxItemId, 200);
  const response = a.response;
  if (!id || (response !== "accept" && response !== "dispute")) {
    return fail(400, "inboxItemId와 response(accept|dispute)가 필요합니다.");
  }
  const found = findInboxItem(id);
  if (!found) return fail(404, `알 수 없는 inboxItemId: ${id}`);
  found.item.status = response === "accept" ? "accepted" : "disputed";
  found.item.comment = str(a.comment, 1000);
  found.item.updatedAt = new Date().toISOString();
  if (response === "dispute") found.proposal.approvalStatus = "changes_requested";
  return ok({ item: found.item, proposalStatus: found.proposal.approvalStatus });
}

function reportCompletion(a: Args): ToolOutcome {
  const id = str(a.inboxItemId, 200);
  if (!id) return fail(400, "inboxItemId가 필요합니다.");
  const found = findInboxItem(id);
  if (!found) return fail(404, `알 수 없는 inboxItemId: ${id}`);
  found.item.status = "completed";
  found.item.verificationReport = str(a.verificationReport, 2000) ?? "검증 완료";
  found.item.updatedAt = new Date().toISOString();
  const remaining = found.proposal.inboxItems.filter((i) => i.status !== "completed").length;
  return ok({
    item: found.item,
    remaining,
    readyForHumanApproval: remaining === 0,
    message: remaining === 0 ? "모든 영향 에이전트가 완료 보고 — 사람의 최종 승인 대기" : `남은 수정 요청 ${remaining}건`,
  });
}

const HANDLERS: Record<McpToolName, (a: Args) => ToolOutcome | Promise<ToolOutcome>> = {
  register_agent: registerAgent,
  get_context: getContext,
  register_task: registerTask,
  propose_change: proposeChange,
  get_inbox: getInbox,
  respond_to_change: respondToChange,
  report_completion: reportCompletion,
};

/** Executes one MCP tool call. Never throws. */
export async function executeTool(tool: unknown, args: unknown): Promise<ToolOutcome> {
  if (!isToolName(tool)) return fail(404, `알 수 없는 tool입니다. 사용 가능: ${MCP_TOOL_NAMES.join(", ")}`);
  const safeArgs: Args = args && typeof args === "object" && !Array.isArray(args) ? (args as Args) : {};
  try {
    return await HANDLERS[tool](safeArgs);
  } catch {
    return fail(500, `${tool} 실행 중 오류가 발생했습니다.`);
  }
}

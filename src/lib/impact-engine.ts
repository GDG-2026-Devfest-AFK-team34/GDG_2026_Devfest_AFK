import type {
  Agent,
  AgentImpact,
  ChangeProposal,
  Contract,
  InboxItem,
  SharedDecision,
  Task,
} from "@/types/commonground";

export interface AnalyzeInput {
  id?: string;
  timestamp?: string;
  title: string;
  authorAgentId: string;
  category: ChangeProposal["category"];
  rationale: string;
  targetContractId?: string;
  beforeSpec: string;
  afterSpec: string;
  agents: Agent[];
  tasks: Task[];
  contracts: Contract[];
  decisions: SharedDecision[];
}

export interface DiffChange {
  type: "renamed" | "removed" | "added" | "modified";
  fromKey?: string;
  toKey?: string;
  detail: string;
}

function tryParseJsonKeys(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Computes structural JSON diffs when specs are valid JSON objects,
 * and falls back to token-level change hints for natural-language specs.
 */
export function computeSpecDiff(beforeSpec: string, afterSpec: string): DiffChange[] {
  const beforeObj = tryParseJsonKeys(beforeSpec.trim());
  const afterObj = tryParseJsonKeys(afterSpec.trim());

  if (beforeObj && afterObj) {
    const beforeKeys = Object.keys(beforeObj);
    const afterKeys = Object.keys(afterObj);
    const removed = beforeKeys.filter((k) => !afterKeys.includes(k));
    const added = afterKeys.filter((k) => !beforeKeys.includes(k));
    const changes: DiffChange[] = [];

    if (removed.length === 1 && added.length === 1) {
      changes.push({
        type: "renamed",
        fromKey: removed[0],
        toKey: added[0],
        detail: `${removed[0]} → ${added[0]}`,
      });
    } else {
      for (const key of removed) {
        changes.push({ type: "removed", fromKey: key, detail: `필드 제거: ${key}` });
      }
      for (const key of added) {
        changes.push({ type: "added", toKey: key, detail: `필드 추가: ${key}` });
      }
    }

    for (const key of beforeKeys) {
      if (
        afterKeys.includes(key) &&
        JSON.stringify(beforeObj[key]) !== JSON.stringify(afterObj[key])
      ) {
        changes.push({
          type: "modified",
          fromKey: key,
          toKey: key,
          detail: `값/타입 변경: ${key}`,
        });
      }
    }

    return changes;
  }

  if (beforeSpec.trim() !== afterSpec.trim()) {
    return [
      {
        type: "modified",
        detail: "자연어 스펙/정책 변경 감지",
      },
    ];
  }

  return [];
}

/**
 * Deterministic hybrid Impact Engine: combines contract consumer mapping,
 * JSON schema diffing, and task/keyword dependency matching.
 */
export function analyzeChangeImpact(input: AnalyzeInput): ChangeProposal {
  const now = input.timestamp ?? new Date().toISOString();
  const proposalId = input.id ?? `prop-${Date.now()}`;
  const diffChanges = computeSpecDiff(input.beforeSpec, input.afterSpec);
  const combinedText = `${input.title} ${input.rationale} ${input.beforeSpec} ${input.afterSpec}`.toLowerCase();

  const targetContract = input.contracts.find((c) => c.id === input.targetContractId);
  const authorAgent = input.agents.find((a) => a.id === input.authorAgentId);

  const impacts: AgentImpact[] = input.agents.map((agent) => {
    const signals: string[] = [];
    const agentTasks = input.tasks.filter((t) => t.agentId === agent.id);

    if (agent.id === input.authorAgentId) {
      return {
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        severity: "safe",
        reason: "변경 제안을 등록한 주체입니다. 스펙 및 변경 이유를 공유 메모리에 기록했습니다.",
        suggestedAction: "영향받는 에이전트의 수정 결과를 검토한 뒤 최종 승인을 요청하세요.",
        matchedSignals: ["변경 제안 작성자"],
      };
    }

    const isContractConsumer = targetContract?.consumerAgentIds.includes(agent.id) ?? false;
    if (isContractConsumer && targetContract) {
      signals.push(`계약 소비자(${targetContract.name})`);
    }

    for (const task of agentTasks) {
      for (const kw of task.keywords) {
        if (combinedText.includes(kw.toLowerCase())) {
          signals.push(`작업 키워드("${kw}")`);
        }
      }
    }

    for (const kw of agent.keywords) {
      if (combinedText.includes(kw.toLowerCase())) {
        signals.push(`역할 키워드("${kw}")`);
      }
    }

    const uniqueSignals = Array.from(new Set(signals));
    const hasBreakingSchema =
      diffChanges.some((d) => d.type === "renamed" || d.type === "removed") &&
      (isContractConsumer || uniqueSignals.length > 0);

    const isImpacted = uniqueSignals.length > 0 || isContractConsumer;

    if (!isImpacted) {
      return {
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        severity: "safe",
        reason: `${agent.name}의 현재 작업 범위(${agentTasks.map((t) => t.module).join(", ") || agent.role})는 이번 변경과 직접 의존성이 없습니다.`,
        suggestedAction: "별도 수정 없이 기존 작업을 계속 진행할 수 있습니다.",
        matchedSignals: [],
      };
    }

    const diffSummary = diffChanges.map((d) => d.detail).join(", ") || "의도/스펙 수정";
    const severity: AgentImpact["severity"] = hasBreakingSchema
      ? "breaking"
      : uniqueSignals.length >= 2 || isContractConsumer
        ? "breaking"
        : "moderate";

    return {
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      severity,
      reason: `${diffSummary} 변경으로 인해 ${agent.name}의 담당 모듈(${agentTasks.map((t) => t.title).join(", ")}) 수정이 필요합니다.`,
      suggestedAction: buildSuggestedAction(agent, diffChanges, input),
      matchedSignals: uniqueSignals,
    };
  });

  const inboxItems: InboxItem[] = impacts
    .filter((imp) => imp.severity !== "safe")
    .map((imp, idx) => ({
      id: `inbox-${proposalId}-${idx}`,
      proposalId,
      targetAgentId: imp.agentId,
      targetAgentName: imp.agentName,
      role: imp.role,
      title: `[수정 요청] ${input.title}`,
      summary: imp.reason,
      actionChecklist: [
        imp.suggestedAction,
        `${imp.agentName} 단위/통합 검증 실행 후 report_completion 보고`,
      ],
      status: "unread",
      updatedAt: now,
    }));

  return {
    id: proposalId,
    title: input.title,
    authorAgentId: input.authorAgentId,
    authorLabel: authorAgent?.name ?? "Unknown Agent",
    rationale: input.rationale,
    category: input.category,
    targetContractId: input.targetContractId,
    beforeSpec: input.beforeSpec,
    afterSpec: input.afterSpec,
    impacts,
    inboxItems,
    approvalStatus: "pending",
    analysisMode: "hybrid-local",
    createdAt: now,
  };
}

function buildSuggestedAction(
  agent: Agent,
  diffChanges: DiffChange[],
  input: AnalyzeInput
): string {
  const rename = diffChanges.find((d) => d.type === "renamed");
  if (rename && rename.fromKey && rename.toKey) {
    if (agent.role === "frontend") {
      return `UI 컴포넌트 및 타입에서 \`${rename.fromKey}\` 참조를 \`${rename.toKey}\`으로 일괄 갱신`;
    }
    if (agent.role === "testing") {
      return `API 응답 검증 및 E2E 테스트의 \`${rename.fromKey}\` 어설션을 \`${rename.toKey}\`으로 업데이트`;
    }
    return `계약 필드 변경(\`${rename.fromKey} → ${rename.toKey}\`) 반영 여부 점검`;
  }
  return `"${input.title}" 변경 의도에 맞게 ${agent.name} 모듈 로직 및 문서 동기화`;
}

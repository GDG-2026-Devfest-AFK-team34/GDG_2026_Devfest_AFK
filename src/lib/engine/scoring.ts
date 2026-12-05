import type { Agent, AgentImpact, Contract, DecisionConflict, Task } from "@/types/commonground";
import type { DiffChange } from "./diff";
import { groupKey, matchKeyword, mentionsRole } from "./lexicon";

function contractKeys(contract: Contract): Set<string> {
  const keys = new Set(contract.fields.map((f) => f.toLowerCase()));
  for (const raw of [contract.schemaBefore, contract.schemaAfter]) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") Object.keys(parsed).forEach((k) => keys.add(k.toLowerCase()));
    } catch {
      /* non-JSON schema: fields only */
    }
  }
  return keys;
}

/** Without an explicit target, infer the contract whose fields are renamed/removed (consumer propagation). */
export function inferContract(contracts: Contract[], diff: DiffChange[]): Contract | undefined {
  const touched = diff
    .filter((d) => d.type === "renamed" || d.type === "removed")
    .map((d) => (d.fromKey ?? "").split(".").pop()?.toLowerCase() ?? "")
    .filter(Boolean);
  if (touched.length === 0) return undefined;
  return contracts.find((c) => {
    const keys = contractKeys(c);
    return touched.some((k) => keys.has(k));
  });
}

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

export interface Evidence {
  signals: string[];
  score: number;
  isConsumer: boolean;
  conflicts: DecisionConflict[];
}

export function collectEvidence(
  agent: Agent,
  tasks: Task[],
  text: string,
  targetContract: Contract | undefined,
  conflicts: DecisionConflict[]
): Evidence {
  const signals: string[] = [];
  let score = 0;
  const isConsumer = targetContract?.consumerAgentIds.includes(agent.id) ?? false;
  if (isConsumer && targetContract) {
    signals.push(`계약 소비자(${targetContract.name})`);
    score += 3;
  }

  const seenGroups = new Set<string>();
  const matchedTerms = new Set<string>();
  const addKeyword = (kw: string, label: string, weight: number) => {
    const g = groupKey(kw);
    if (seenGroups.has(g)) return 0;
    const m = matchKeyword(kw, text);
    if (!m) return 0;
    seenGroups.add(g);
    matchedTerms.add(m.matchedTerm);
    signals.push(m.viaSynonym ? `${label}("${kw}"≈${m.matchedTerm})` : `${label}("${kw}")`);
    return weight;
  };

  let taskScore = 0;
  for (const task of tasks.filter((t) => t.agentId === agent.id)) {
    for (const kw of task.keywords) taskScore += addKeyword(kw, "작업 키워드", 1.5);
  }
  let roleScore = 0;
  for (const kw of agent.keywords) roleScore += addKeyword(kw, "역할 키워드", 1);
  score += Math.min(taskScore, 3) + Math.min(roleScore, 2);

  const mention = mentionsRole(agent.role, text);
  if (mention && !matchedTerms.has(mention)) {
    signals.push(`역할 직접 언급("${mention}")`);
    score += 1.5;
  }

  const mine = conflicts.filter((c) => c.affectedRoles.includes(agent.role));
  for (const c of mine) {
    signals.push(c.kind === "conflict" ? `공유 결정 충돌(${c.decisionId} v${c.decisionVersion})` : `공유 결정 관련(${c.decisionId})`);
    score += c.kind === "conflict" ? 3 : 0.5;
  }
  return { signals: Array.from(new Set(signals)), score, isConsumer, conflicts: mine };
}

export function judgeImpact(agent: Agent, ev: Evidence, diff: DiffChange[], structured: boolean) {
  const breakingSchema = diff.some((d) => d.type === "renamed" || d.type === "removed");
  const typeChange = diff.some((d) => d.detail.startsWith("타입 변경"));
  const hasConflict = ev.conflicts.some((c) => c.kind === "conflict");

  let severity: AgentImpact["severity"] = "safe";
  let why = "직접 의존 신호가 없습니다.";
  if ((ev.isConsumer && (breakingSchema || typeChange)) || hasConflict || ev.score >= 4 || (breakingSchema && ev.score >= 3)) {
    severity = "breaking";
    why = ev.isConsumer && (breakingSchema || typeChange)
      ? "계약 소비자인데 필드 제거/이름/타입 변경이 있어 즉시 런타임 오류 위험"
      : hasConflict
        ? "공유 결정과 충돌 — 합의 없이 진행 시 팀 간 구현 불일치"
        : "작업·역할 키워드 다수가 일치해 직접 수정이 필요";
  } else if (ev.score >= 1 || ev.isConsumer) {
    severity = "moderate";
    why = "일부 신호만 일치 — 동작 확인 및 경미한 수정 필요";
  }

  const confidence =
    severity === "safe"
      ? clamp(72 + (structured ? 15 : 6) - ev.score * 10, 55, 92)
      : clamp(40 + (ev.isConsumer ? 25 : 0) + (structured ? 10 : 0) + (hasConflict ? 15 : 0) + Math.min(ev.signals.length * 6, 24), 35, 97);
  return { severity, confidence, riskRationale: `${why} (신호 ${ev.signals.length}개, 점수 ${ev.score.toFixed(1)})` };
}

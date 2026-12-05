import { diffDocuments, valueAt } from "./diff";
import { createGeminiModel } from "./gemini";
import { AnalysisError, escapePointer, isNonblank, parseInput, snapshotOf } from "./input";
import type { ParsedInput } from "./input";
import { responseSchema, systemInstruction, validateModelOutput } from "./model-output";
import { errorStatuses } from "./types";
import type {
  AnalysisInput, AnalysisModel, AnalysisResult, AnalysisSnapshot, ContractDiff, ImpactFinding, ProposedRecipient,
  TaskCoverage, TaskSnapshot,
} from "./types";

export { diffContracts } from "./diff";
export { createGeminiModel } from "./gemini";
export { AnalysisError, sha256 } from "./input";
export type * from "./types";

export function createAnalysisSnapshot(input: AnalysisInput): AnalysisSnapshot {
  return snapshotOf(parseInput(input));
}

export function isAnalysisSnapshotCurrent(snapshot: AnalysisSnapshot, currentInput: AnalysisInput): boolean {
  return snapshot.inputHash === createAnalysisSnapshot(currentInput).inputHash;
}

const schemaPath = "/responseSchema(?:/properties/[^/]*|/additionalProperties)*";
const fieldPath = new RegExp(`^${schemaPath}/properties/[^/]*$`, "u");
const constraintPath = new RegExp(`^(${schemaPath})/(type|enum|additionalProperties)(?:/\\d+)?$`, "u");
const requiredPath = new RegExp(`^(${schemaPath})/required(?:/\\d+)?$`, "u");

function relatedPaths(left: string, right: string): boolean {
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

function structuralTargets(change: ContractDiff, input: ParsedInput): string[] {
  const { path } = change;
  if (path === "/path" || path === "/method" || path === "/contractKey") return [""];
  if (change.op === "remove" && fieldPath.test(path)) return [path];
  const constraint = constraintPath.exec(path);
  if (constraint) return [constraint[1]];
  const required = requiredPath.exec(path);
  if (!required) return [];

  const parent = required[1];
  const before = valueAt(input.active, `${parent}/required`);
  const after = valueAt(input.proposed, `${parent}/required`);
  const wasRequired = new Set<string>(Array.isArray(before) ? before : []);
  const nowRequired = new Set<string>(Array.isArray(after) ? after : []);
  const changed = [...new Set([...wasRequired, ...nowRequired])]
    .filter((key) => wasRequired.has(key) !== nowRequired.has(key));
  if (path !== `${parent}/required`) {
    const oldItem = valueAt(input.active, path);
    const newItem = valueAt(input.proposed, path);
    return changed.filter((key) => key === oldItem || key === newItem)
      .map((key) => `${parent}/properties/${escapePointer(key)}`);
  }
  return changed.map((key) => `${parent}/properties/${escapePointer(key)}`);
}

function coverageOf(task: TaskSnapshot, input: ParsedInput, changes: { path: string; targets: string[] }[]): TaskCoverage {
  const selectors = task.contractRefs.filter(({ contractId }) => contractId === input.contractId)
    .flatMap((reference) => reference.selectors.length === 0 ? [""] : reference.selectors)
    .filter((selector) => valueAt(input.active, selector) !== undefined);
  return {
    taskId: task.id,
    referencesDeclared: task.referencesDeclared,
    sourceIds: task.snippets.map(({ id }) => id),
    matchedChangePaths: changes.filter(({ targets }) =>
      targets.some((target) => selectors.some((selector) => relatedPaths(target, selector)))).map(({ path }) => path),
  };
}

function ruleFinding(task: TaskSnapshot, coverage: TaskCoverage, contractId: string): ImpactFinding | undefined {
  const base = { taskId: task.id, evidence: [], derivedBy: "rule" as const };
  if (coverage.matchedChangePaths.length > 0) {
    return { ...base, verdict: "affected", severity: "high",
      reason: "등록된 계약 의존 경로에 구조 변경이 있습니다.",
      suggestedActions: coverage.matchedChangePaths.map((path) =>
        `${path} 변경을 반영하고 제안 계약으로 등록된 의존 작업을 테스트하세요.`), questions: [] };
  }
  if (task.contractRefs.length > 0 && task.contractRefs.every((reference) => reference.contractId !== contractId)) {
    return { ...base, verdict: "no_evidence", severity: "low",
      reason: "등록된 계약 의존성은 다른 계약만 가리킵니다.", suggestedActions: [], questions: [] };
  }
  if (!task.snippets.some(({ text }) => isNonblank(text))) {
    return { ...base, verdict: "unknown", severity: "medium",
      reason: "등록된 자료에서 이 변경의 영향을 확인할 수 없습니다.",
      suggestedActions: [], questions: ["변경된 계약을 사용하는 코드 조각을 등록할 수 있나요?"] };
  }
}

function mergeFinding(model: Omit<ImpactFinding, "derivedBy">, rule?: ImpactFinding): ImpactFinding {
  if (rule) {
    if (rule.verdict === "affected" && model.verdict === "affected" && model.evidence.length > 0) {
      return { ...model, severity: rule.severity, derivedBy: "hybrid",
        suggestedActions: model.suggestedActions.length > 0 ? model.suggestedActions : rule.suggestedActions };
    }
    return rule;
  }
  if (model.verdict === "affected" || model.verdict === "possible") {
    if (model.evidence.length === 0) {
      throw new AnalysisError("AI_OUTPUT_INVALID", "An AI impact finding lacks verified source evidence.");
    }
    if (model.suggestedActions.length === 0) {
      throw new AnalysisError("AI_OUTPUT_INVALID", "An AI impact finding lacks adaptation instructions.");
    }
  }
  if ((model.verdict === "possible" || model.verdict === "unknown") && model.questions.length === 0) {
    throw new AnalysisError("AI_OUTPUT_INVALID", "A finding that needs confirmation lacks a follow-up question.");
  }
  return { ...model, derivedBy: "ai" };
}

function fail(error: AnalysisError, snapshot: AnalysisSnapshot | null = null, diff: ContractDiff[] = [],
  coverage: TaskCoverage[] = []): AnalysisResult {
  return {
    state: "failed", snapshot, diff, coverage, findings: [], recipientPlan: [],
    error: { code: error.code, status: errorStatuses[error.code], message: error.message, field: error.field },
  };
}

/** Analyze a registered task snapshot for CG-07 to persist and recheck before approval. */
export async function analyzeImpact(input: AnalysisInput, { model = createGeminiModel() }: {
  model?: AnalysisModel;
} = {}): Promise<AnalysisResult> {
  let parsed: ParsedInput;
  try {
    parsed = parseInput(input);
  } catch (error) {
    if (!(error instanceof AnalysisError)) throw error;
    return fail(error);
  }

  const snapshot = snapshotOf(parsed);
  const diff = diffDocuments(parsed.active, parsed.proposed);
  const changes = diff.map((change) => ({ path: change.path, targets: structuralTargets(change, parsed) }));
  const coverage = parsed.tasks.map((task) => coverageOf(task, parsed, changes));
  const rules = parsed.tasks.map((task, index) => ruleFinding(task, coverage[index], parsed.contractId));
  const recipients = new Map<string, ProposedRecipient>();

  try {
    let findings: ImpactFinding[] = [];
    if (parsed.tasks.length > 0) {
      const { contractId, active, proposed, reason } = parsed;
      const prompt = JSON.stringify({ contractId, active, proposed, reason, diff, analyzedTaskIds: snapshot.analyzedTaskIds,
        tasks: parsed.tasks.map((task, index) => ({
          id: task.id, title: task.title, description: task.description, contractRefs: task.contractRefs,
          ruleVerdict: rules[index]?.verdict, matchedChangePaths: coverage[index].matchedChangePaths,
          snippets: task.snippets.map(({ id, sha256, text }) => ({ sourceId: id, sourceHash: sha256, text })),
        })),
      });
      const output = await model({ systemInstruction, prompt, responseSchema });
      const validated = validateModelOutput(output, parsed.tasks);
      findings = parsed.tasks.map((task, index) => {
        const finding = validated.get(task.id);
        if (!finding) throw new AnalysisError("AI_OUTPUT_INVALID", "The response omitted a task.");
        return mergeFinding(finding, rules[index]);
      });
    }
    for (const [index, finding] of findings.entries()) {
      if (finding.verdict === "no_evidence") continue;
      const agentId = parsed.tasks[index].ownerAgentId;
      const recipient = recipients.get(agentId) ?? { agentId, taskIds: [] };
      recipient.taskIds.push(finding.taskId);
      recipients.set(agentId, recipient);
    }
    return { state: "succeeded", snapshot, diff, coverage, findings, recipientPlan: [...recipients.values()] };
  } catch (error) {
    return fail(error instanceof AnalysisError ? error : new AnalysisError("AI_UNAVAILABLE", "Analysis model failed."),
      snapshot, diff, coverage);
  }
}

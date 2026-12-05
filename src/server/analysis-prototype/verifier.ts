/**
 * Server-Side Analysis Finding & Evidence Citation Verifier (CG-05 / INV-07 / INV-08).
 *
 * Guarantees:
 * - Exact 1-to-1 coverage of `analyzedTaskIds` (no missing, duplicate, or unknown taskIds).
 * - Every `EvidenceCitation` matches an actual `SourceSnippet` on that task, 1-based inclusive
 *   line range, exact quote substring, and server-recomputed `sourceHash`.
 * - Tasks with `!referencesDeclared && snippets.length === 0` are ALWAYS forced to `unknown`
 *   (never silently downgraded to `no_evidence`).
 * - AI findings NEVER downgrade deterministic rule `affected` findings.
 */

import {
  DomainError,
  normalizeLineEndings,
  type EvidenceCitation,
  type FindingDerivedBy,
  type ImpactFinding,
  type ImpactSeverity,
  type ImpactVerdict,
  type TaskSnapshot,
} from "@/domain";

const VALID_VERDICTS = new Set<ImpactVerdict>(["affected", "possible", "no_evidence", "unknown"]);
const VALID_SEVERITIES = new Set<ImpactSeverity>(["high", "medium", "low"]);

export interface RawCandidateCitation {
  sourceId: unknown;
  lineStart: unknown;
  lineEnd: unknown;
  quote: unknown;
  sourceHash?: unknown;
}

export interface RawCandidateFinding {
  taskId: unknown;
  verdict: unknown;
  severity: unknown;
  reason: unknown;
  evidence: unknown;
  suggestedActions?: unknown;
  questions?: unknown;
}

/**
 * Verifies a single EvidenceCitation against the task's registered SourceSnippets
 * and recomputes `sourceHash` on the server (INV-08).
 */
export function verifyEvidenceCitation(
  raw: RawCandidateCitation,
  task: TaskSnapshot,
): EvidenceCitation {
  if (!raw || typeof raw !== "object") {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Invalid citation object for task "${task.id}".`,
      true,
      { taskId: task.id },
    );
  }

  const sourceId = typeof raw.sourceId === "string" ? raw.sourceId.trim() : "";
  const snippet = task.snippets.find((s) => s.id === sourceId);
  if (!snippet) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Citation references unknown sourceId "${sourceId}" on task "${task.id}".`,
      true,
      { taskId: task.id, sourceId },
    );
  }

  const lineStart = typeof raw.lineStart === "number" ? raw.lineStart : Number(raw.lineStart);
  const lineEnd = typeof raw.lineEnd === "number" ? raw.lineEnd : Number(raw.lineEnd);
  if (
    !Number.isInteger(lineStart) ||
    !Number.isInteger(lineEnd) ||
    lineStart < 1 ||
    lineEnd < lineStart
  ) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Citation line range (${String(raw.lineStart)}..${String(raw.lineEnd)}) is invalid on task "${task.id}".`,
      true,
      { taskId: task.id, sourceId, lineStart: raw.lineStart, lineEnd: raw.lineEnd },
    );
  }

  const normalizedSnippet = normalizeLineEndings(snippet.text);
  const lines = normalizedSnippet.split("\n");
  if (lineEnd > lines.length) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Citation lineEnd (${lineEnd}) exceeds snippet line count (${lines.length}) for "${sourceId}".`,
      true,
      { taskId: task.id, sourceId, lineEnd, totalLines: lines.length },
    );
  }

  const quoteRaw = typeof raw.quote === "string" ? normalizeLineEndings(raw.quote) : "";
  if (!quoteRaw.trim()) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Citation quote is empty for sourceId "${sourceId}" on task "${task.id}".`,
      true,
      { taskId: task.id, sourceId },
    );
  }

  const sliceText = lines.slice(lineStart - 1, lineEnd).join("\n");
  if (!sliceText.includes(quoteRaw)) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Citation quote does not match lines ${lineStart}..${lineEnd} of "${sourceId}" on task "${task.id}".`,
      true,
      { taskId: task.id, sourceId, lineStart, lineEnd },
    );
  }

  // If caller supplied a sourceHash, it must match the server's sha256 if non-empty
  if (
    typeof raw.sourceHash === "string" &&
    raw.sourceHash.trim().length > 0 &&
    raw.sourceHash.trim() !== snippet.sha256
  ) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Citation sourceHash mismatch for "${sourceId}" on task "${task.id}".`,
      true,
      { taskId: task.id, sourceId },
    );
  }

  return {
    sourceId: snippet.id,
    sourceHash: snippet.sha256,
    lineStart,
    lineEnd,
    quote: quoteRaw,
  };
}

function normalizeStringList(raw: unknown, maxItems = 8, maxLen = 300): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    out.push(trimmed.slice(0, maxLen));
    if (out.length >= maxItems) break;
  }
  return out;
}

function dedupeCitations(citations: EvidenceCitation[]): EvidenceCitation[] {
  const seen = new Set<string>();
  const out: EvidenceCitation[] = [];
  for (const c of citations) {
    const key = `${c.sourceId}:${c.lineStart}:${c.lineEnd}:${c.quote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export interface VerifyFindingsInput {
  analyzedTaskIds: string[];
  tasks: TaskSnapshot[];
  candidateFindings: RawCandidateFinding[];
  ruleFindings: ImpactFinding[];
  mode: "rule" | "ai";
}

/**
 * Verifies exact 1-to-1 coverage of `analyzedTaskIds`, validates every citation against
 * stored snippet text/hashes, enforces `unknown` for tasks with missing inputs, and
 * prevents AI from downgrading deterministic `affected` findings.
 */
export function verifyAndMergeFindings(input: VerifyFindingsInput): ImpactFinding[] {
  const { analyzedTaskIds, tasks, candidateFindings, ruleFindings, mode } = input;

  if (!Array.isArray(candidateFindings)) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      "Analysis output findings must be an array.",
      true,
    );
  }

  const expectedSet = new Set(analyzedTaskIds);
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const ruleMap = new Map(ruleFindings.map((f) => [f.taskId, f]));
  const seenTaskIds = new Set<string>();
  const verifiedByTask = new Map<string, ImpactFinding>();

  for (const raw of candidateFindings) {
    if (!raw || typeof raw !== "object") {
      throw new DomainError(502, "AI_OUTPUT_INVALID", "Finding entry must be an object.", true);
    }

    const taskId = typeof raw.taskId === "string" ? raw.taskId.trim() : "";
    if (!taskId || !expectedSet.has(taskId)) {
      throw new DomainError(
        502,
        "AI_OUTPUT_INVALID",
        `Analysis output contains unknown taskId "${taskId}".`,
        true,
        { taskId },
      );
    }
    if (seenTaskIds.has(taskId)) {
      throw new DomainError(
        502,
        "AI_OUTPUT_INVALID",
        `Analysis output contains duplicate finding for taskId "${taskId}".`,
        true,
        { taskId },
      );
    }
    seenTaskIds.add(taskId);

    const task = taskMap.get(taskId);
    if (!task) {
      throw new DomainError(
        502,
        "AI_OUTPUT_INVALID",
        `Task snapshot not found for "${taskId}".`,
        true,
        { taskId },
      );
    }

    const verdict = raw.verdict as ImpactVerdict;
    if (!VALID_VERDICTS.has(verdict)) {
      throw new DomainError(
        502,
        "AI_OUTPUT_INVALID",
        `Invalid verdict "${String(raw.verdict)}" for task "${taskId}".`,
        true,
        { taskId, verdict: raw.verdict },
      );
    }

    const severity: ImpactSeverity = VALID_SEVERITIES.has(raw.severity as ImpactSeverity)
      ? (raw.severity as ImpactSeverity)
      : verdict === "affected"
        ? "high"
        : verdict === "possible" || verdict === "unknown"
          ? "medium"
          : "low";

    const reason = typeof raw.reason === "string" ? raw.reason.trim().slice(0, 600) : "";
    if (!reason) {
      throw new DomainError(
        502,
        "AI_OUTPUT_INVALID",
        `Finding reason is empty for task "${taskId}".`,
        true,
        { taskId },
      );
    }

    if (!Array.isArray(raw.evidence)) {
      throw new DomainError(
        502,
        "AI_OUTPUT_INVALID",
        `Finding evidence must be an array for task "${taskId}".`,
        true,
        { taskId },
      );
    }

    const verifiedEvidence = dedupeCitations(
      raw.evidence.map((c) => verifyEvidenceCitation(c as RawCandidateCitation, task)),
    );

    const ruleFinding = ruleMap.get(taskId);
    const missingInputs = !task.referencesDeclared && task.snippets.length === 0;

    let finalVerdict: ImpactVerdict = verdict;
    let finalSeverity: ImpactSeverity = severity;
    let finalReason = reason;
    let finalEvidence = verifiedEvidence;
    let finalActions = normalizeStringList(raw.suggestedActions);
    let finalQuestions = normalizeStringList(raw.questions);
    let derivedBy: FindingDerivedBy = mode;

    // INV-07 / INV-08: Task with no referencesDeclared AND no snippets MUST be `unknown`
    if (missingInputs) {
      finalVerdict = "unknown";
      finalSeverity = "medium";
      finalEvidence = [];
      if (finalQuestions.length === 0) {
        finalQuestions = [
          ruleFinding?.questions[0] ??
            "의존성 선언과 코드 조각이 없어 이 작업이 변경 대상 규약을 사용하는지 확인해 주세요.",
        ];
      }
      if (mode === "ai") {
        derivedBy = "hybrid";
      }
    } else if (mode === "ai" && ruleFinding) {
      // Never allow AI to downgrade deterministic `affected` finding
      if (ruleFinding.verdict === "affected" && finalVerdict !== "affected") {
        finalVerdict = "affected";
        finalSeverity = "high";
        finalEvidence = dedupeCitations([...ruleFinding.evidence, ...verifiedEvidence]);
        finalReason = `${ruleFinding.reason} (AI 참고: ${reason})`;
        if (finalActions.length === 0) {
          finalActions = [...ruleFinding.suggestedActions];
        }
        derivedBy = "hybrid";
      } else if (ruleFinding.verdict === "affected") {
        finalEvidence = dedupeCitations([...ruleFinding.evidence, ...verifiedEvidence]);
        if (finalActions.length === 0) {
          finalActions = [...ruleFinding.suggestedActions];
        }
        derivedBy = "hybrid";
      } else if (finalVerdict === "affected" && finalEvidence.length === 0 && ruleFinding.evidence.length > 0) {
        finalEvidence = [...ruleFinding.evidence];
        derivedBy = "hybrid";
      } else {
        derivedBy = ruleFinding.verdict === finalVerdict ? "hybrid" : "ai";
      }
    }

    verifiedByTask.set(taskId, {
      taskId,
      verdict: finalVerdict,
      severity: finalSeverity,
      reason: finalReason,
      evidence: finalEvidence,
      suggestedActions: finalActions,
      questions: finalQuestions,
      derivedBy,
    });
  }

  // Ensure zero omitted taskIds
  const missingTaskIds = analyzedTaskIds.filter((id) => !seenTaskIds.has(id));
  if (missingTaskIds.length > 0) {
    throw new DomainError(
      502,
      "AI_OUTPUT_INVALID",
      `Analysis output omitted required taskIds: ${missingTaskIds.join(", ")}.`,
      true,
      { missingTaskIds },
    );
  }

  // Return findings in canonical analyzedTaskIds order
  return analyzedTaskIds.map((id) => verifiedByTask.get(id)!);
}

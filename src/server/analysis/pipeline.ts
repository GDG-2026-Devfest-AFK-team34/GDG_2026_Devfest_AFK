/**
 * Hybrid Intent & Contract Impact Analysis Pipeline + Handshake Alignment Check
 * (CG-05 / INV-06 / INV-07 / INV-08).
 *
 * - Runs deterministic rule + semantic diff analysis for both `API_CONTRACT` and `REQUIREMENT`.
 * - When `GEMINI_API_KEY` is set, invokes Gemini Structured Output (native fetch, configurable
 *   `AI_REQUEST_TIMEOUT_MS` default 15000ms, max 1 retry) and verifies every task & citation
 *   server-side via `verifyAndMergeFindings`.
 * - Honest AI Transparency (`INV-06`):
 *   - If `GEMINI_API_KEY` is set and Gemini fails, times out, or fails citation verification,
 *     returns `{ ok: false, error }` so the caller marks `analysis.state = "failed"` (NEVER
 *     silently faking AI success!).
 *   - If `GEMINI_API_KEY` is NOT set, runs the deterministic rule engine clearly labeled
 *     `engine: "hybrid-rule-v1"` (NEVER claiming Gemini ran).
 */

import {
  DomainError,
  isDomainError,
  isRequirementDocument,
  normalizeLineEndings,
  type AlignmentCheck,
  type AnalysisCoverage,
  type ChangeDTO,
  type ContractDocument,
  type DiffRow,
  type EvidenceCitation,
  type HandshakeDTO,
  type ImpactFinding,
  type IntentBody,
  type RequirementDocument,
  type TaskSnapshot,
} from "@/domain";
import {
  computeIntentDiff,
  enforceAnalysisInputLimits,
  extractAlignmentKeyPoints,
  extractSemanticDescriptionFields,
  extractTouchedResponseFields,
  validateIntentDocument,
} from "./diff";
import { verifyAndMergeFindings, type RawCandidateFinding } from "./verifier";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_AI_TIMEOUT_MS = 15_000;
const MAX_AI_RETRIES = 1;

export const RULE_ENGINE_ID = "hybrid-rule-v1";

// ---------------------------------------------------------------------------
// Deterministic Evidence Matchers
// ---------------------------------------------------------------------------

function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findContractFieldCitations(task: TaskSnapshot, field: string): EvidenceCitation[] {
  const escaped = escapeRegex(field);
  const wordRe = new RegExp(`(\\.|\\b)${escaped}\\b`);
  const contextRe = new RegExp(`[.\\s{(\\['"]${escaped}\\b`);
  const hits: EvidenceCitation[] = [];

  for (const snippet of task.snippets) {
    const lines = normalizeLineEndings(snippet.text).split("\n");
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      if (wordRe.test(line) && contextRe.test(line)) {
        const quote = line.trim();
        if (quote) {
          hits.push({
            sourceId: snippet.id,
            sourceHash: snippet.sha256,
            lineStart: idx + 1,
            lineEnd: idx + 1,
            quote,
          });
        }
      }
    }
  }
  return hits;
}

function findRequirementTermCitations(task: TaskSnapshot, terms: string[]): EvidenceCitation[] {
  if (terms.length === 0) return [];
  const lowerTerms = terms.map((t) => t.toLowerCase()).filter(Boolean);
  const hits: EvidenceCitation[] = [];

  for (const snippet of task.snippets) {
    const lines = normalizeLineEndings(snippet.text).split("\n");
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      const lowerLine = line.toLowerCase();
      if (lowerTerms.some((term) => lowerLine.includes(term))) {
        const quote = line.trim();
        if (quote) {
          hits.push({
            sourceId: snippet.id,
            sourceHash: snippet.sha256,
            lineStart: idx + 1,
            lineEnd: idx + 1,
            quote,
          });
        }
      }
    }
  }

  // Prioritize earlier-declared terms (e.g., primary target operation)
  const rank = (quote: string) => {
    const lower = quote.toLowerCase();
    const idx = lowerTerms.findIndex((t) => lower.includes(t));
    return idx < 0 ? lowerTerms.length : idx;
  };
  return hits.sort((a, b) => rank(a.quote) - rank(b.quote));
}

function computeCoverage(tasks: TaskSnapshot[]): AnalysisCoverage {
  const missingInputTaskIds = tasks
    .filter((t) => !t.referencesDeclared && t.snippets.length === 0)
    .map((t) => t.id);

  return {
    registeredTaskCount: tasks.length,
    analyzedTaskCount: tasks.length - missingInputTaskIds.length,
    missingInputTaskIds,
    repositoryScanned: false,
  };
}

// ---------------------------------------------------------------------------
// Deterministic Rule Engine (API_CONTRACT + REQUIREMENT)
// ---------------------------------------------------------------------------

function runContractRuleAnalysis(
  contractId: string,
  baseBody: ContractDocument,
  proposedBody: ContractDocument,
  diff: DiffRow[],
  tasks: TaskSnapshot[],
): { findings: ImpactFinding[]; summary: string } {
  const touchedFields = extractTouchedResponseFields(diff);
  const semanticFields = extractSemanticDescriptionFields(baseBody, proposedBody);

  const findings: ImpactFinding[] = tasks.map((task) => {
    const refs = task.contractRefs.filter(
      (r) => r.contractId === contractId || r.contractId === baseBody.contractKey,
    );

    if (!task.referencesDeclared && task.snippets.length === 0) {
      return {
        taskId: task.id,
        verdict: "unknown",
        severity: "medium",
        reason: "의존성 선언과 코드 조각이 없어 영향을 판단할 자료가 부족합니다.",
        evidence: [],
        suggestedActions: [],
        questions: ["이 작업이 변경 대상 규약을 사용하는지 확인해 주세요."],
        derivedBy: "rule",
      };
    }

    const directHits = refs.length > 0 ? touchedFields.flatMap((f) => findContractFieldCitations(task, f)) : [];
    if (directHits.length > 0) {
      const roleLabel = refs[0].role === "producer" ? "생산자" : "소비자";
      return {
        taskId: task.id,
        verdict: "affected",
        severity: "high",
        reason: `${roleLabel}로 선언된 작업의 코드가 변경되는 필드(${touchedFields.join(", ")})를 직접 사용합니다.`,
        evidence: directHits,
        suggestedActions: [
          "후보 규약의 필드에 맞춰 코드를 수정",
          "관련 테스트 확인 후 결과 보고",
        ],
        questions: [],
        derivedBy: "rule",
      };
    }

    // Even if contractRef wasn't explicitly bound, check snippet references if touched fields appear
    const semanticHits = refs.length > 0 ? semanticFields.flatMap((f) => findContractFieldCitations(task, f)) : [];
    if (semanticHits.length > 0) {
      return {
        taskId: task.id,
        verdict: "possible",
        severity: "medium",
        reason: `필드 구조는 같지만 설명(description)이 바뀌어 ${semanticFields.join(", ")}의 의미가 달라질 수 있습니다.`,
        evidence: semanticHits,
        suggestedActions: [
          "변경된 의미(단위·형식)에 맞춰 표시·계산·검증 로직 점검",
        ],
        questions: ["표시·계산 로직이 바뀐 의미를 반영해야 하는지 확인해 주세요."],
        derivedBy: "rule",
      };
    }

    if (refs.length > 0 && diff.length > 0) {
      return {
        taskId: task.id,
        verdict: "possible",
        severity: "low",
        reason: "변경 대상 규약을 참조한다고 선언했지만 등록된 코드 조각에서 직접 사용처를 찾지 못했습니다.",
        evidence: [],
        suggestedActions: [],
        questions: ["선언한 참조가 이번 변경 필드와 관련 있는지 확인해 주세요."],
        derivedBy: "rule",
      };
    }

    return {
      taskId: task.id,
      verdict: "no_evidence",
      severity: "low",
      reason: "등록된 참조와 코드 조각에서 변경 대상과의 직접 연결을 찾지 못했습니다. 제공된 범위에 한정한 결과입니다.",
      evidence: [],
      suggestedActions: [],
      questions: [],
      derivedBy: "rule",
    };
  });

  const affectedCount = findings.filter((f) => f.verdict === "affected").length;
  const possibleCount = findings.filter((f) => f.verdict === "possible").length;
  const summary =
    diff.length === 0
      ? "현재 계약과 제안 사이에 구조 차이가 없습니다."
      : `구조 변경 ${diff.length}건 · 직접 영향 ${affectedCount}개 · 영향 가능성 ${possibleCount}개 · 등록된 ${tasks.length}개 작업 기준`;

  return { findings, summary };
}

function runRequirementRuleAnalysis(
  contractId: string,
  baseBody: RequirementDocument,
  proposedBody: RequirementDocument,
  diff: DiffRow[],
  tasks: TaskSnapshot[],
): { findings: ImpactFinding[]; summary: string } {
  const terms = Array.from(new Set([...(baseBody.terms ?? []), ...(proposedBody.terms ?? [])]));

  const findings: ImpactFinding[] = tasks.map((task) => {
    const refs = task.contractRefs.filter(
      (r) => r.contractId === contractId || r.contractId === baseBody.contractKey,
    );

    if (!task.referencesDeclared && task.snippets.length === 0) {
      return {
        taskId: task.id,
        verdict: "unknown",
        severity: "medium",
        reason: "의존성 선언과 코드 조각이 없어 이 요구사항과의 관련성을 판단할 자료가 부족합니다.",
        evidence: [],
        suggestedActions: [],
        questions: ["이 작업이 바뀐 요구사항의 적용 범위에 들어가는지 확인해 주세요."],
        derivedBy: "rule",
      };
    }

    const termHits = diff.length > 0 ? findRequirementTermCitations(task, terms) : [];

    if (refs.length > 0 && termHits.length > 0) {
      const roleLabel = refs[0].role === "producer" ? "구현" : "사용";
      return {
        taskId: task.id,
        verdict: "affected",
        severity: "high",
        reason: `이 요구사항을 ${roleLabel}한다고 선언한 작업이며, 등록된 코드가 바뀐 규칙의 대상 동작을 직접 다룹니다. API 스키마가 바뀌지 않아도 의도 변경으로 수정이 필요합니다.`,
        evidence: termHits,
        suggestedActions: [
          "바뀐 요구사항에 맞게 작업을 조정",
          "조정 결과와 확인 근거를 보고",
        ],
        questions: [],
        derivedBy: "rule",
      };
    }

    if (refs.length > 0 && diff.length > 0) {
      return {
        taskId: task.id,
        verdict: "possible",
        severity: "medium",
        reason: "이 요구사항을 참조한다고 선언했지만 등록된 코드에서 관련 동작을 찾지 못했습니다.",
        evidence: [],
        suggestedActions: [],
        questions: ["이 작업에서 바뀐 규칙이 적용되는 위치를 알려 주세요."],
        derivedBy: "rule",
      };
    }

    if (termHits.length > 0) {
      return {
        taskId: task.id,
        verdict: "possible",
        severity: "low",
        reason: "참조 선언은 없지만 등록된 코드에 관련 용어가 나타납니다. 같은 규칙의 적용 대상인지 확인이 필요합니다.",
        evidence: termHits,
        suggestedActions: [],
        questions: ["이 코드가 바뀐 요구사항의 대상인지 확인해 주세요."],
        derivedBy: "rule",
      };
    }

    return {
      taskId: task.id,
      verdict: "no_evidence",
      severity: "low",
      reason: "등록된 참조와 코드 조각에서 이 요구사항과의 직접 연결을 찾지 못했습니다. 제공된 범위에 한정한 결과입니다.",
      evidence: [],
      suggestedActions: [],
      questions: [],
      derivedBy: "rule",
    };
  });

  const affectedCount = findings.filter((f) => f.verdict === "affected").length;
  const summary =
    diff.length === 0
      ? "현재 요구사항과 제안 문장이 같습니다."
      : `요구사항 문장 변경 · 직접 영향 ${affectedCount}개 작업 · 등록된 ${tasks.length}개 작업 기준`;

  return { findings, summary };
}

export function runDeterministicAnalysis(input: {
  contractId: string;
  baseBody: IntentBody;
  proposedBody: IntentBody;
  tasks: TaskSnapshot[];
}): { diff: DiffRow[]; findings: ImpactFinding[]; coverage: AnalysisCoverage; summary: string } {
  const { contractId, baseBody, proposedBody, tasks } = input;
  const diff = computeIntentDiff(baseBody, proposedBody);
  const coverage = computeCoverage(tasks);
  const analyzedTaskIds = tasks.map((t) => t.id);

  const rawResult =
    isRequirementDocument(baseBody) && isRequirementDocument(proposedBody)
      ? runRequirementRuleAnalysis(contractId, baseBody, proposedBody, diff, tasks)
      : runContractRuleAnalysis(
          contractId,
          baseBody as ContractDocument,
          proposedBody as ContractDocument,
          diff,
          tasks,
        );

  const verifiedFindings = verifyAndMergeFindings({
    analyzedTaskIds,
    tasks,
    candidateFindings: rawResult.findings,
    ruleFindings: rawResult.findings,
    mode: "rule",
  });

  return {
    diff,
    findings: verifiedFindings,
    coverage,
    summary: rawResult.summary,
  };
}

// ---------------------------------------------------------------------------
// Gemini Structured Output Integration (Optional when GEMINI_API_KEY is set)
// ---------------------------------------------------------------------------

const GEMINI_ANALYSIS_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    findings: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          taskId: { type: "STRING" },
          verdict: {
            type: "STRING",
            enum: ["affected", "possible", "no_evidence", "unknown"],
          },
          severity: {
            type: "STRING",
            enum: ["high", "medium", "low"],
          },
          reason: { type: "STRING" },
          evidence: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                sourceId: { type: "STRING" },
                lineStart: { type: "INTEGER" },
                lineEnd: { type: "INTEGER" },
                quote: { type: "STRING" },
              },
              required: ["sourceId", "lineStart", "lineEnd", "quote"],
            },
          },
          suggestedActions: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
          questions: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
        },
        required: [
          "taskId",
          "verdict",
          "severity",
          "reason",
          "evidence",
          "suggestedActions",
          "questions",
        ],
      },
    },
  },
  required: ["summary", "findings"],
};

function getAiTimeoutMs(): number {
  const parsed = Number(process.env.AI_REQUEST_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 120_000) {
    return Math.floor(parsed);
  }
  return DEFAULT_AI_TIMEOUT_MS;
}

function buildGeminiPrompt(input: {
  contractId: string;
  reason: string;
  baseBody: IntentBody;
  proposedBody: IntentBody;
  diff: DiffRow[];
  tasks: TaskSnapshot[];
  ruleFindings: ImpactFinding[];
}): string {
  const payload = {
    contractId: input.contractId,
    changeReason: input.reason,
    baseDocument: input.baseBody,
    proposedDocument: input.proposedBody,
    deterministicDiff: input.diff,
    tasks: input.tasks.map((t) => ({
      taskId: t.id,
      ownerAgentId: t.ownerAgentId,
      title: t.title,
      description: t.description,
      referencesDeclared: t.referencesDeclared,
      contractRefs: t.contractRefs,
      snippets: t.snippets.map((s) => ({
        sourceId: s.id,
        path: s.path,
        lines: normalizeLineEndings(s.text)
          .split("\n")
          .map((line, i) => ({ lineNumber: i + 1, text: line })),
      })),
    })),
    deterministicRuleBaseline: input.ruleFindings.map((f) => ({
      taskId: f.taskId,
      verdict: f.verdict,
      severity: f.severity,
      evidenceCount: f.evidence.length,
    })),
  };

  return [
    "You are CommonGround's Hybrid Impact Analysis engine.",
    "STRICT INVARIANTS:",
    "1. Return EXACTLY ONE finding for EVERY taskId in `tasks` (no duplicates, no omissions, no invented taskIds).",
    "2. Never output numeric confidence percentages or claim '100% compatible' / 'all agents safe'.",
    "3. If a task has referencesDeclared=false AND snippets=[], its verdict MUST be 'unknown' with empty evidence.",
    "4. Every citation in `evidence` MUST use an exact `sourceId` from that task's snippets, 1-based inclusive `lineStart`..`lineEnd`, and `quote` MUST be an exact verbatim substring of those lines.",
    "5. Never downgrade a deterministicRuleBaseline verdict of 'affected'.",
    "6. Write `summary`, `reason`, `suggestedActions`, and `questions` in concise, factual Korean.",
    JSON.stringify(payload),
  ].join("\n");
}

interface RawGeminiAnalysisPayload {
  summary?: unknown;
  findings?: unknown;
}

async function callGeminiOnce(
  prompt: string,
  apiKey: string,
  model: string,
  timeoutMs: number,
): Promise<RawGeminiAnalysisPayload> {
  const endpoint = process.env.GEMINI_API_BASE?.trim().replace(/\/$/, "") || DEFAULT_GEMINI_ENDPOINT;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${endpoint}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: GEMINI_ANALYSIS_SCHEMA,
        },
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      throw new DomainError(
        res.status === 504 ? 504 : 503,
        res.status === 504 ? "AI_TIMEOUT" : "AI_UNAVAILABLE",
        `AI analysis provider returned HTTP ${res.status}.`,
        retryable,
        { status: res.status },
      );
    }

    const body = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!rawText.trim()) {
      throw new DomainError(502, "AI_OUTPUT_INVALID", "AI provider returned an empty response.", true);
    }

    try {
      return JSON.parse(rawText) as RawGeminiAnalysisPayload;
    } catch {
      throw new DomainError(502, "AI_OUTPUT_INVALID", "AI provider returned malformed JSON.", true);
    }
  } catch (err) {
    if (isDomainError(err)) throw err;
    const isAbort =
      (err instanceof Error && err.name === "AbortError") ||
      (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError");
    if (isAbort) {
      throw new DomainError(
        504,
        "AI_TIMEOUT",
        `AI analysis request timed out after ${timeoutMs}ms.`,
        true,
        { timeoutMs },
      );
    }
    throw new DomainError(
      503,
      "AI_UNAVAILABLE",
      "Failed to reach the AI analysis provider.",
      true,
    );
  } finally {
    clearTimeout(timer);
  }
}

export type PipelineExecutionResult =
  | {
      ok: true;
      engine: string;
      model: string | null;
      summary: string;
      diff: DiffRow[];
      findings: ImpactFinding[];
      coverage: AnalysisCoverage;
    }
  | {
      ok: false;
      engine: string;
      model: string;
      diff: DiffRow[];
      coverage: AnalysisCoverage;
      error: {
        httpStatus: number;
        code: "AI_OUTPUT_INVALID" | "AI_UNAVAILABLE" | "AI_TIMEOUT";
        message: string;
      };
    };

/**
 * Executes the complete Hybrid Impact Analysis pipeline:
 * 1. Validates documents (`422 UNSUPPORTED_CONTRACT`) & enforces input limits (`413 INPUT_TOO_LARGE`).
 * 2. Runs deterministic diff & rule baseline.
 * 3. If `GEMINI_API_KEY` is configured: calls Gemini Structured Output (timeout + max 1 retry)
 *    and verifies findings/citations strictly. On failure, returns `{ ok: false, error }` so
 *    the service records `analysis.state = "failed"` (INV-06).
 * 4. If `GEMINI_API_KEY` is absent: returns deterministic `hybrid-rule-v1` result honestly.
 */
export async function executeHybridAnalysisPipeline(input: {
  contractId: string;
  reason: string;
  baseBody: IntentBody;
  proposedBody: IntentBody;
  tasks: TaskSnapshot[];
}): Promise<PipelineExecutionResult> {
  const validBase = validateIntentDocument(input.baseBody);
  const validProposed = validateIntentDocument(input.proposedBody);
  enforceAnalysisInputLimits(validBase, validProposed, input.tasks);

  const deterministic = runDeterministicAnalysis({
    contractId: input.contractId,
    baseBody: validBase,
    proposedBody: validProposed,
    tasks: input.tasks,
  });

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: true,
      engine: RULE_ENGINE_ID,
      model: null,
      summary: deterministic.summary,
      diff: deterministic.diff,
      findings: deterministic.findings,
      coverage: deterministic.coverage,
    };
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const timeoutMs = getAiTimeoutMs();
  const analyzedTaskIds = input.tasks.map((t) => t.id);
  const prompt = buildGeminiPrompt({
    contractId: input.contractId,
    reason: input.reason,
    baseBody: validBase,
    proposedBody: validProposed,
    diff: deterministic.diff,
    tasks: input.tasks,
    ruleFindings: deterministic.findings,
  });

  let lastError: DomainError | null = null;
  for (let attempt = 0; attempt <= MAX_AI_RETRIES; attempt += 1) {
    try {
      const parsed = await callGeminiOnce(prompt, apiKey, model, timeoutMs);
      const verified = verifyAndMergeFindings({
        analyzedTaskIds,
        tasks: input.tasks,
        candidateFindings: (parsed.findings ?? []) as RawCandidateFinding[],
        ruleFindings: deterministic.findings,
        mode: "ai",
      });
      const summary =
        typeof parsed.summary === "string" && parsed.summary.trim().length > 0
          ? parsed.summary.trim().slice(0, 600)
          : deterministic.summary;

      return {
        ok: true,
        engine: `gemini:${model}+rule`,
        model,
        summary,
        diff: deterministic.diff,
        findings: verified,
        coverage: deterministic.coverage,
      };
    } catch (err) {
      lastError = isDomainError(err)
        ? err
        : new DomainError(503, "AI_UNAVAILABLE", "AI analysis execution failed.", true);

      if (!lastError.retryable || attempt >= MAX_AI_RETRIES) {
        break;
      }
    }
  }

  const code: "AI_OUTPUT_INVALID" | "AI_UNAVAILABLE" | "AI_TIMEOUT" =
    lastError?.code === "AI_TIMEOUT"
      ? "AI_TIMEOUT"
      : lastError?.code === "AI_OUTPUT_INVALID"
        ? "AI_OUTPUT_INVALID"
        : "AI_UNAVAILABLE";
  const httpStatus = code === "AI_TIMEOUT" ? 504 : code === "AI_OUTPUT_INVALID" ? 502 : 503;

  return {
    ok: false,
    engine: `gemini:${model}`,
    model,
    diff: deterministic.diff,
    coverage: deterministic.coverage,
    error: {
      httpStatus,
      code,
      message: lastError?.message ?? "AI analysis failed.",
    },
  };
}

// ---------------------------------------------------------------------------
// Semantic Handshake Alignment Evaluator (Advisory — not proof of correctness)
// ---------------------------------------------------------------------------

/**
 * Evaluates whether an agent's submitted Semantic Handshake (`understoodIntent`)
 * addresses the key change points of the target change.
 *
 * Advisory heuristic only (never claims proof of correctness).
 */
export function evaluateHandshakeAlignment(
  change: Pick<ChangeDTO, "proposedBody" | "reason">,
  handshake: Pick<HandshakeDTO, "understoodIntent" | "concerns" | "responseStatus">,
  options: { baseBody?: IntentBody | null; diff?: DiffRow[] } = {},
): AlignmentCheck {
  const checkedAt = new Date().toISOString();
  const understood = (handshake.understoodIntent ?? "").trim();

  if (!understood) {
    return {
      verdict: "INSUFFICIENT_EVIDENCE",
      reasons: ["제출된 이해 내용(understoodIntent)이 비어 있어 일치 여부를 판단할 수 없습니다."],
      missingPoints: [],
      engine: RULE_ENGINE_ID,
      checkedAt,
    };
  }

  const diff =
    options.diff ??
    (options.baseBody ? computeIntentDiff(options.baseBody, change.proposedBody) : []);
  const keyPoints = extractAlignmentKeyPoints(options.baseBody, change.proposedBody, diff);

  if (keyPoints.length === 0) {
    return {
      verdict: "INSUFFICIENT_EVIDENCE",
      reasons: ["대조할 변경 핵심 항목이 부족합니다. 담당자가 이해 내용을 직접 확인해 주세요."],
      missingPoints: [],
      engine: RULE_ENGINE_ID,
      checkedAt,
    };
  }

  const lowerUnderstood = understood.toLowerCase();
  const missingPoints = keyPoints.filter((point) => !lowerUnderstood.includes(point.toLowerCase()));

  if (missingPoints.length === 0) {
    return {
      verdict: "ALIGNED",
      reasons: [
        `이해 내용에서 변경 핵심 항목(${keyPoints.map((k) => `"${k}"`).join(", ")})이 모두 확인되었습니다.`,
      ],
      missingPoints: [],
      engine: RULE_ENGINE_ID,
      checkedAt,
    };
  }

  return {
    verdict: "POSSIBLE_MISUNDERSTANDING",
    reasons: [
      `이해 내용에서 변경 핵심 항목(${missingPoints.map((k) => `"${k}"`).join(", ")})이 확인되지 않았습니다.`,
    ],
    missingPoints,
    engine: RULE_ENGINE_ID,
    checkedAt,
  };
}

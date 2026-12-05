/**
 * 개발용 fixture — 자연어 요구사항 변경 분석과 이해 일치 검사 (규칙 기반, AI 아님).
 * 요구사항에 등록된 관련 용어로 작업 자료의 원문 행을 찾고, 찾지 못하면 불확실성으로 남긴다.
 * 실제 서버의 AI 분석(POST /changes/:id/analyze)과 정렬 검사로 대체된다.
 */
import type { AlignmentCheck, AnalysisCoverage, DiffRow, ImpactFinding, RequirementDocument, TaskSnapshot } from "../types";

const norm = (s: string) => s.toLowerCase();

function termLines(task: TaskSnapshot, terms: string[]) {
  const hits: ImpactFinding["evidence"] = [];
  for (const s of task.snippets) {
    s.text.split("\n").forEach((line, i) => {
      if (terms.some((t) => norm(line).includes(norm(t)))) {
        hits.push({ sourceId: s.id, sourceHash: s.sha256, lineStart: i + 1, lineEnd: i + 1, quote: line.trim() });
      }
    });
  }
  // 등록 순서가 앞선 용어(대상 동작)를 먼저 인용한다
  const rank = (q: string) => { const i = terms.findIndex((t) => norm(q).includes(norm(t))); return i < 0 ? terms.length : i; };
  return hits.sort((a, b) => rank(a.quote) - rank(b.quote));
}

/** 공백 기준 단어 중 이전 문장에 없던 단어 (조사 일부 제거) */
export function addedWords(before: string, after: string): string[] {
  const clean = (w: string) => w.replace(/[.,!?·"'()]/g, "").replace(/(은|는|이|가|을|를|과|와|만|에게|의)$/, "");
  const prev = new Set(before.split(/\s+/).map(clean));
  return Array.from(new Set(after.split(/\s+/).map(clean).filter((w) => w.length >= 2 && !prev.has(w))));
}

export function analyzeRequirement(
  intentId: string,
  before: RequirementDocument,
  after: RequirementDocument,
  tasks: TaskSnapshot[],
  hints: Record<string, string[]> = {},
): { diff: DiffRow[]; findings: ImpactFinding[]; coverage: AnalysisCoverage; summary: string } {
  const diff: DiffRow[] = before.statement === after.statement ? [] : [{ path: "/statement", before: before.statement, after: after.statement, kind: "changed" }];
  const terms = Array.from(new Set([...(before.terms ?? []), ...(after.terms ?? [])]));
  const findings: ImpactFinding[] = tasks.map((t) => {
    const refs = t.contractRefs.filter((r) => r.contractId === intentId);
    const base = { taskId: t.id, suggestedActions: [] as string[], questions: [] as string[], derivedBy: "rule" as const };
    if (!t.referencesDeclared && t.snippets.length === 0) {
      return { ...base, verdict: "unknown", severity: "medium", evidence: [], reason: "의존성 선언과 코드 조각이 없어 이 요구사항과의 관련성을 판단할 자료가 부족합니다.", questions: ["이 작업이 바뀐 요구사항의 적용 범위에 들어가는지 확인해 주세요."] };
    }
    const lines = diff.length ? termLines(t, terms) : [];
    if (refs.length && lines.length) {
      const role = refs[0].role === "producer" ? "구현" : "사용";
      return {
        ...base, verdict: "affected", severity: "high", evidence: lines,
        reason: `이 요구사항을 ${role}한다고 선언한 작업이며, 등록된 코드가 바뀐 규칙의 대상 동작을 직접 다룹니다. API 스키마나 코드가 바뀌지 않아도 의도 변경으로 수정이 필요합니다.`,
        suggestedActions: hints[t.id] ?? ["바뀐 요구사항에 맞게 작업을 조정", "조정 결과와 확인 근거를 보고"],
      };
    }
    if (refs.length) {
      return { ...base, verdict: "possible", severity: "medium", evidence: [], reason: "이 요구사항을 참조한다고 선언했지만 등록된 코드에서 관련 동작을 찾지 못했습니다.", questions: ["이 작업에서 바뀐 규칙이 적용되는 위치를 알려 주세요."] };
    }
    if (lines.length) {
      return { ...base, verdict: "possible", severity: "low", evidence: lines, reason: "참조 선언은 없지만 등록된 코드에 관련 용어가 나타납니다. 같은 규칙의 적용 대상인지 확인이 필요합니다.", questions: ["이 코드가 바뀐 요구사항의 대상인지 확인해 주세요."] };
    }
    return { ...base, verdict: "no_evidence", severity: "low", evidence: [], reason: "등록된 참조와 코드 조각에서 이 요구사항과의 직접 연결을 찾지 못했습니다. 제공된 범위에 한정한 결과입니다." };
  });
  const affected = findings.filter((f) => f.verdict === "affected").length;
  const coverage: AnalysisCoverage = {
    registeredTaskCount: tasks.length,
    analyzedTaskCount: tasks.filter((t) => t.referencesDeclared || t.snippets.length > 0).length,
    missingInputTaskIds: tasks.filter((t) => !t.referencesDeclared && t.snippets.length === 0).map((t) => t.id),
    repositoryScanned: false,
  };
  const summary = diff.length === 0
    ? "현재 요구사항과 제안 문장이 같습니다."
    : `요구사항 문장 변경 · 코드·스키마 변경 없음 · 직접 영향 ${affected}개 작업 · 등록된 ${tasks.length}개 작업 기준`;
  return { diff, findings, coverage, summary };
}

/**
 * 키워드 대조(규칙 기반 휴리스틱): 이해 내용(understoodIntent)에 바뀐 규칙의 새 단어가 모두 나오는지만 본다.
 * 적용 계획의 단어로 이해 내용의 누락을 가리지 않는다. 동의어·부정·"만" 같은 범위 표현은 판별하지 못한다.
 * 참고용 관찰이며 의미 검증이 아니다.
 */
export function checkAlignment(keyPoints: string[], understood: string): AlignmentCheck {
  const at = new Date().toISOString();
  if (!understood.trim() || keyPoints.length === 0) {
    return { verdict: "INSUFFICIENT_EVIDENCE", reasons: ["이해 내용 또는 대조할 변경 핵심 단어가 없습니다."], missingPoints: [], engine: "fixture-rule", checkedAt: at };
  }
  const missing = keyPoints.filter((k) => !norm(understood).includes(norm(k)));
  if (missing.length === 0) {
    return { verdict: "ALIGNED", reasons: [`이해 내용에서 변경 핵심 단어(${keyPoints.map((k) => `"${k}"`).join(", ")})를 모두 찾았습니다.`], missingPoints: [], engine: "fixture-rule", checkedAt: at };
  }
  return { verdict: "POSSIBLE_MISUNDERSTANDING", reasons: [`이해 내용에서 ${missing.map((k) => `"${k}"`).join(", ")}를 찾지 못했습니다.`], missingPoints: missing, engine: "fixture-rule", checkedAt: at };
}

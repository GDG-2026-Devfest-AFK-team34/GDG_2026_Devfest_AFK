/**
 * 개발용 fixture 분석 — 브라우저에서 실제로 계산하는 규칙 기반 분석.
 * 구조 diff와 코드 조각의 정확한 인용만 사용한다. AI 분석이 아니다.
 * 백엔드 연결 후에는 서버 분석(POST /changes/:id/analyze)으로 대체된다.
 */
import type { AnalysisCoverage, ContractDocument, DiffRow, ImpactFinding, TaskSnapshot } from "../types";

const show = (v: unknown) => (v === undefined ? null : JSON.stringify(v));

function walk(a: unknown, b: unknown, path: string, rows: DiffRow[]) {
  const isObj = (v: unknown) => v !== null && typeof v === "object";
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) walk(a[i], b[i], `${path}/${i}`, rows);
    return;
  }
  if (isObj(a) && isObj(b) && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const keys = Array.from(new Set([...Object.keys(ao), ...Object.keys(bo)]));
    for (const k of keys) {
      const p = `${path}/${k}`;
      if (!(k in bo)) rows.push({ path: p, before: show(ao[k]), after: null, kind: "removed" });
      else if (!(k in ao)) rows.push({ path: p, before: null, after: show(bo[k]), kind: "added" });
      else walk(ao[k], bo[k], p, rows);
    }
    return;
  }
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (a === undefined) rows.push({ path, before: null, after: show(b), kind: "added" });
  else if (b === undefined) rows.push({ path, before: show(a), after: null, kind: "removed" });
  else rows.push({ path, before: show(a), after: show(b), kind: "changed" });
}

export function structuralDiff(before: ContractDocument, after: ContractDocument): DiffRow[] {
  const rows: DiffRow[] = [];
  walk(before, after, "", rows);
  return rows;
}

/** 제거·수정된 응답 필드 이름 (예: name) */
function touchedFields(diff: DiffRow[]): string[] {
  const out = new Set<string>();
  for (const r of diff) {
    const m = /^\/responseSchema\/properties\/([^/]+)/.exec(r.path);
    if (m && r.kind !== "added") out.add(m[1]);
    if (/^\/responseSchema\/required\/\d+$/.test(r.path) && r.before) out.add(JSON.parse(r.before) as string);
  }
  return Array.from(out);
}

function semanticFields(before: ContractDocument, after: ContractDocument): string[] {
  if (before.description === after.description) return [];
  const props = Object.keys(((before.responseSchema as { properties?: object }).properties) ?? {});
  return props.filter((p) => after.description.includes(p) || before.description.includes(p));
}

function findLines(task: TaskSnapshot, field: string) {
  const re = new RegExp(`(\\.|\\b)${field}\\b`);
  const hits: ImpactFinding["evidence"] = [];
  for (const s of task.snippets) {
    s.text.split("\n").forEach((line, i) => {
      if (re.test(line) && new RegExp(`[.\\s{(]${field}\\b`).test(line)) {
        hits.push({ sourceId: s.id, sourceHash: s.sha256, lineStart: i + 1, lineEnd: i + 1, quote: line.trim() });
      }
    });
  }
  return hits;
}

export function analyzeFixture(
  contractId: string,
  before: ContractDocument,
  after: ContractDocument,
  tasks: TaskSnapshot[],
): { diff: DiffRow[]; findings: ImpactFinding[]; coverage: AnalysisCoverage; summary: string } {
  const diff = structuralDiff(before, after);
  const fields = touchedFields(diff);
  const semantic = semanticFields(before, after);
  const findings: ImpactFinding[] = tasks.map((t) => {
    const refs = t.contractRefs.filter((r) => r.contractId === contractId);
    const base = { taskId: t.id, suggestedActions: [] as string[], questions: [] as string[], derivedBy: "rule" as const };
    if (!t.referencesDeclared && t.snippets.length === 0) {
      return { ...base, verdict: "unknown", severity: "medium", evidence: [], reason: "의존성 선언과 코드 조각이 없어 영향을 판단할 자료가 부족합니다.", questions: ["이 작업이 변경 대상 규약을 사용하는지 확인해 주세요."] };
    }
    const direct = refs.length ? fields.flatMap((f) => findLines(t, f)) : [];
    if (direct.length) {
      const role = refs[0].role === "producer" ? "생산자" : "소비자";
      return { ...base, verdict: "affected", severity: "high", evidence: direct, reason: `${role}로 선언된 작업의 코드가 변경되는 필드(${fields.join(", ")})를 직접 사용합니다.`, suggestedActions: ["후보 규약의 필드에 맞춰 코드를 수정", "관련 테스트 확인 후 결과 보고"] };
    }
    const sem = refs.length ? semantic.flatMap((f) => findLines(t, f)) : [];
    if (sem.length) {
      return { ...base, verdict: "possible", severity: "medium", evidence: sem, reason: `필드 구조는 같지만 설명(description)이 바뀌어 ${semantic.join(", ")}의 의미가 달라질 수 있습니다.`, questions: ["표시·계산 로직이 바뀐 의미를 반영해야 하는지 확인해 주세요."] };
    }
    if (refs.length) {
      return { ...base, verdict: "possible", severity: "low", evidence: [], reason: "변경 대상 규약을 참조한다고 선언했지만 코드 조각에서 직접 사용처를 찾지 못했습니다.", questions: ["선언한 참조가 이번 변경 필드와 관련 있는지 확인해 주세요."] };
    }
    return { ...base, verdict: "no_evidence", severity: "low", evidence: [], reason: "등록된 참조와 코드 조각에서 변경 대상과의 직접 연결을 찾지 못했습니다. 제공된 범위에 한정한 결과입니다." };
  });
  const affected = findings.filter((f) => f.verdict === "affected").length;
  const coverage: AnalysisCoverage = {
    registeredTaskCount: tasks.length,
    analyzedTaskCount: tasks.filter((t) => t.referencesDeclared || t.snippets.length > 0).length,
    missingInputTaskIds: tasks.filter((t) => !t.referencesDeclared && t.snippets.length === 0).map((t) => t.id),
    repositoryScanned: false,
  };
  const summary = diff.length === 0
    ? "현재 계약과 제안 사이에 구조 차이가 없습니다."
    : `구조 변경 ${diff.length}건 · 직접 영향 ${affected}개 작업 · 등록된 ${tasks.length}개 작업 기준`;
  return { diff, findings, coverage, summary };
}

/** 표시용 간이 해시 (fixture 전용, 보안 용도 아님) */
export function fixtureHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fx-${h.toString(16).padStart(8, "0")}`;
}

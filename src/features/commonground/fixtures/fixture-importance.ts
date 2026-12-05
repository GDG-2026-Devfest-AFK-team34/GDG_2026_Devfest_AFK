/**
 * 개발용 fixture — 변경의 실제 적용 중요도 판정 (규칙 기반, AI 아님). 서버가 같은 규칙을 실행하는 것이 목표다.
 *
 * ① 등록된 중요도에서 출발: 의도의 importance, 없으면 요구사항 = CORE, API 계약 = MINOR.
 * ② 규칙으로 올리기만 한다 (MINOR → CORE). 아래 중 하나라도 해당하면 CORE:
 *    - 권한·보안 / 결제·금액 / 개인정보 관련 내용이 바뀐다
 *    - 수정이 필요한(affected) 작업을 가진 에이전트가 3곳 이상이다
 *    - 필드 삭제·타입 변경·필수 항목 변경처럼 기존 코드가 깨지는 변경이다
 * CORE → MINOR로 낮추는 건 사람(owner)만 의도의 중요도를 바꿔서 할 수 있다.
 */
import { bodyToText, intentImportance, isRequirement } from "../intent";
import type { ContractView, DiffRow, ImpactFinding, ImportanceAssessment, IntentBody, TaskSnapshot } from "../types";

export const ESCALATE_AGENT_THRESHOLD = 3;

const SENSITIVE: { label: string; words: string[] }[] = [
  { label: "권한·보안", words: ["권한", "관리자", "인증", "보안", "비밀번호", "permission", "role", "admin", "auth", "password", "token", "secret"] },
  { label: "결제·금액", words: ["결제", "금액", "가격", "환불", "payment", "price", "amount", "refund", "billing"] },
  { label: "개인정보", words: ["개인정보", "이메일", "전화번호", "주소", "email", "phone", "address"] },
];

/** 바뀐 부분의 글자만 대상으로 민감 분야를 찾는다 (바뀌지 않은 부분은 보지 않는다) */
function sensitiveHits(diff: DiffRow[], base: IntentBody, proposed: IntentBody): { label: string; word: string }[] {
  const text = (isRequirement(base) && isRequirement(proposed)
    ? `${bodyToText(base)} ${bodyToText(proposed)}`
    : diff.map((r) => `${r.path} ${r.before ?? ""} ${r.after ?? ""}`).join(" ")).toLowerCase();
  const out: { label: string; word: string }[] = [];
  for (const g of SENSITIVE) {
    const w = g.words.find((x) => text.includes(x.toLowerCase()));
    if (w) out.push({ label: g.label, word: w });
  }
  return out;
}

function breaking(diff: DiffRow[]): string[] {
  const out: string[] = [];
  for (const r of diff) {
    if (!r.path.startsWith("/responseSchema")) continue;
    if (/\/properties\/[^/]+$/.test(r.path) && r.kind === "removed") out.push(`필드 삭제 (${r.path.split("/").pop()})`);
    else if (/\/type$/.test(r.path) && r.kind === "changed") out.push(`타입 변경 (${r.path.replace("/responseSchema/properties/", "")})`);
    else if (/\/required\/\d+$/.test(r.path) && r.kind !== "added" && r.before) out.push(`필수 항목 변경 (${r.before})`);
  }
  return Array.from(new Set(out));
}

export function assessImportance(
  contract: Pick<ContractView, "type" | "importance">,
  base: IntentBody,
  proposed: IntentBody,
  result: { diff: DiffRow[]; findings: ImpactFinding[] },
  tasks: TaskSnapshot[],
): ImportanceAssessment {
  const registered = intentImportance(contract);
  const signals: string[] = [];

  for (const h of sensitiveHits(result.diff, base, proposed)) signals.push(`${h.label} 관련 변경 ("${h.word}")`);
  const agents = new Set(result.findings.filter((f) => f.verdict === "affected").map((f) => tasks.find((t) => t.id === f.taskId)?.ownerAgentId).filter(Boolean));
  if (agents.size >= ESCALATE_AGENT_THRESHOLD) signals.push(`수정이 필요한 에이전트 ${agents.size}곳 (기준 ${ESCALATE_AGENT_THRESHOLD}곳 이상)`);
  for (const b of breaking(result.diff)) signals.push(`기존 코드가 깨지는 변경: ${b}`);

  const head = registered === "CORE"
    ? (contract.importance ? "핵심 의도로 등록됨" : "요구사항이라 기본값이 핵심")
    : (contract.importance ? "일반 의도로 등록됨" : "API 계약이라 기본값이 일반");
  const escalated = registered === "MINOR" && signals.length > 0;
  const level = registered === "CORE" || escalated ? "CORE" : "MINOR";
  const reasons = [head, ...signals];
  if (escalated) reasons.push("위 조건에 해당해 이번 변경은 핵심으로 올렸습니다 (사람 승인 1회)");
  if (level === "MINOR") reasons.push("올릴 조건에 해당하지 않아 자동 진행합니다");
  return { level, base: registered, reasons, escalated, engine: "fixture-rule" };
}

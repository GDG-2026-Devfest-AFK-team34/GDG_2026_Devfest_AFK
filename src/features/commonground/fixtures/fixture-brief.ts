/**
 * 개발용 fixture — 결정 카드(DecisionBrief) 만들기. 실제 AI 요약이 아니다.
 * - 제안 본문이 예시 시나리오와 정확히 같으면: 시나리오에 준비된 예시 요약을 쓴다 (engine "fixture-example").
 * - 그 밖에는: 분석 결과(영향 판정)만 다시 정리한다 (engine "fixture-rule"). 새로운 판단을 지어내지 않는다.
 */
import { bodyToText } from "../intent";
import type { DecisionBrief, DiffRow, ImpactFinding, IntentBody, TaskSnapshot } from "../types";
import { SCENARIOS } from "./scenarios";

export function buildBrief(
  contractId: string,
  title: string,
  proposedBody: IntentBody,
  result: { findings: ImpactFinding[]; diff: DiffRow[] },
  tasks: TaskSnapshot[],
): DecisionBrief {
  const scenario = SCENARIOS.find((s) => s.contractId === contractId && s.brief && bodyToText(s.proposedBody) === bodyToText(proposedBody));
  if (scenario?.brief) return { ...scenario.brief, engine: "fixture-example" };

  const name = (id: string) => tasks.find((t) => t.id === id)?.title ?? id;
  const affected = result.findings.filter((f) => f.verdict === "affected");
  const uncertain = result.findings.filter((f) => f.verdict === "possible" || f.verdict === "unknown");
  return {
    headline: `${title}: 수정 필요 ${affected.length}곳, 확인 필요 ${uncertain.length}곳 (바뀐 항목 ${result.diff.length}개)`,
    expectedOutcomes: affected.map((f) => `${name(f.taskId)}: ${f.suggestedActions[0] ?? "바뀐 의도에 맞게 조정"}`),
    risks: uncertain.map((f) => `${name(f.taskId)}: ${f.reason}`),
    preview: null,
    engine: "fixture-rule",
  };
}

import type { DecisionConflict, SharedDecision } from "@/types/commonground";
import type { DiffChange } from "./diff";
import { SCENARIO_PATTERNS, normalize, significantTokens } from "./lexicon";

const CHANGE_VERBS = /변경|폐기|제거|대체|대신|교체|바꾸|replace|deprecate|remove|instead|migrate|→|->/i;

function base(decision: SharedDecision, kind: DecisionConflict["kind"], reason: string): DecisionConflict {
  return {
    decisionId: decision.id,
    decisionTitle: decision.title,
    decisionVersion: decision.version,
    rule: decision.rule,
    kind,
    reason,
    affectedRoles: decision.affectedRoles,
  };
}

/** Field keys introduced by the change (added + rename targets), last path segment only. */
function introducedKeys(diff: DiffChange[]): string[] {
  return diff
    .filter((d) => (d.type === "added" || d.type === "renamed") && d.toKey)
    .map((d) => (d.toKey as string).split(".").pop() as string);
}

type Detector = (d: SharedDecision, text: string, diff: DiffChange[]) => DecisionConflict | null;

/** Naming conventions (camelCase / snake_case) checked against introduced JSON keys. */
const namingDetector: Detector = (d, _text, diff) => {
  const rule = d.rule.toLowerCase();
  const keys = introducedKeys(diff);
  if (keys.length === 0) return null;
  if (rule.includes("camelcase")) {
    const bad = keys.filter((k) => /_|-/.test(k));
    return bad.length
      ? base(d, "conflict", `새 필드 ${bad.join(", ")} 가 camelCase 규칙(v${d.version})을 위반합니다.`)
      : base(d, "related", `새 필드 ${keys.join(", ")} 는 camelCase 규칙을 준수합니다.`);
  }
  if (rule.includes("snake_case")) {
    const bad = keys.filter((k) => /[a-z][A-Z]/.test(k));
    return bad.length
      ? base(d, "conflict", `새 필드 ${bad.join(", ")} 가 snake_case 규칙(v${d.version})을 위반합니다.`)
      : null;
  }
  return null;
};

/** Identifier standard (UUID) vs. integer / ULID / UUIDv7 proposals. */
const identifierDetector: Detector = (d, text) => {
  if (!/uuid/i.test(d.rule)) return null;
  if (SCENARIO_PATTERNS.idType.test(text)) {
    return base(
      d,
      "conflict",
      `식별자 타입을 UUID 외 형식(정수/ULID/UUIDv7)으로 바꾸려 합니다. 공유 결정 "${d.title}" v${d.version}과 충돌 — JWT sub·FK·API 응답 타입 불일치 위험.`
    );
  }
  if (/uuid|식별자|identifier/i.test(text) && CHANGE_VERBS.test(text)) {
    return base(d, "related", `식별자 관련 변경입니다. "${d.title}" 표준(UUID) 준수 여부를 확인하세요.`);
  }
  return null;
};

/** Layering rule (domain logic in services) vs. logic placed in route handlers. */
const layerDetector: Detector = (d, text) => {
  if (!/services/i.test(d.rule)) return null;
  const inRoute = /api route|route handler|라우트|route\.ts/i.test(text);
  const logic = /로직|logic|계산|검증|validation/i.test(text);
  return inRoute && logic
    ? base(d, "conflict", `도메인 로직을 API Route에 두려 합니다. "${d.title}" 규칙(services 계층) 위반 가능성.`)
    : null;
};

/** Generic fallback for user-authored decisions: explicit reference or strong token overlap. */
const genericDetector: Detector = (d, text) => {
  const explicit = text.includes(d.id.toLowerCase()) || text.includes(normalize(d.title));
  if (explicit && CHANGE_VERBS.test(text)) {
    return base(d, "conflict", `변경이 공유 결정 "${d.title}" v${d.version}을 직접 수정/대체합니다. 결정 버전 갱신과 합의가 필요합니다.`);
  }
  const ruleTokens = significantTokens(`${d.title} ${d.rule} ${d.tags.join(" ")}`);
  const textTokens = significantTokens(text);
  const overlap = [...ruleTokens].filter((t) => textTokens.has(t));
  if (explicit || overlap.length >= 3) {
    return base(d, "related", `공유 결정 "${d.title}"과 관련 용어(${overlap.slice(0, 4).join(", ") || d.id})가 겹칩니다.`);
  }
  return null;
};

const DETECTORS: Detector[] = [namingDetector, identifierDetector, layerDetector];

/**
 * Checks a proposed change against live Shared Memory decisions.
 * Specific detectors win; the generic detector covers user-created decisions.
 */
export function detectDecisionConflicts(
  decisions: SharedDecision[],
  combinedText: string,
  diff: DiffChange[]
): DecisionConflict[] {
  const text = normalize(combinedText);
  const results: DecisionConflict[] = [];
  for (const decision of decisions) {
    let found: DecisionConflict | null = null;
    for (const detect of DETECTORS) {
      found = detect(decision, text, diff);
      if (found) break;
    }
    found = found ?? genericDetector(decision, text, diff);
    if (found) results.push(found);
  }
  return results.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "conflict" ? -1 : 1));
}

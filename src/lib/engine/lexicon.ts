import type { AgentRole } from "@/types/commonground";

/**
 * Bilingual (Korean ↔ English) synonym groups. A keyword matches when ANY
 * member of its group appears in the change text. Groups are kept tight on
 * purpose so that, e.g., a pricing change never leaks into auth/DB agents.
 */
const SYNONYM_GROUPS: string[][] = [
  ["name", "이름"],
  ["fullname", "full_name", "성명", "전체 이름"],
  ["프로필", "profile"],
  ["ui", "화면", "컴포넌트", "component"],
  ["요금제", "요금", "pricing", "plan", "가격", "price", "가격표"],
  ["결제", "billing", "payment", "checkout", "청구"],
  ["배너", "banner"],
  ["pro", "유료", "프리미엄", "premium"],
  ["api", "엔드포인트", "endpoint"],
  ["응답", "response", "payload"],
  ["user", "사용자", "유저"],
  ["권한", "permission", "rbac", "인가", "authorization"],
  ["jwt", "access token", "액세스 토큰"],
  ["토큰", "token"],
  ["세션", "session"],
  ["로그인", "login", "signin", "sign-in"],
  ["oauth", "소셜 로그인"],
  ["테이블", "table"],
  ["컬럼", "column"],
  ["마이그레이션", "migration", "migrate"],
  ["스키마", "schema"],
  ["인덱스", "index"],
  ["구독", "subscription"],
  ["테스트", "test", "playwright"],
  ["검증", "verify", "validation", "assert"],
  ["uuid", "식별자", "identifier"],
];

const ROLE_ALIASES: Record<AgentRole, string[]> = {
  frontend: ["frontend", "프론트", "fe"],
  backend: ["backend", "백엔드", "be", "서버"],
  database: ["database", "데이터베이스", "db"],
  auth: ["auth", "인증"],
  testing: ["testing", "qa", "e2e", "테스트"],
};

const STOPWORDS = new Set(["the", "and", "for", "with", "및", "또는", "모든", "한다", "있다"]);

export function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Short ASCII terms (<=3 chars) need word boundaries to avoid "ui" ⊂ "build". */
export function containsTerm(haystack: string, term: string): boolean {
  const t = term.toLowerCase();
  if (!t) return false;
  if (/^[a-z0-9_]{1,3}$/.test(t)) {
    return new RegExp(`(^|[^a-z0-9_])${escapeRegExp(t)}([^a-z0-9_]|$)`).test(haystack);
  }
  return haystack.includes(t);
}

export function synonymsOf(keyword: string): string[] {
  const kw = keyword.toLowerCase();
  const group = SYNONYM_GROUPS.find((g) => g.includes(kw));
  return group ? [kw, ...group.filter((g) => g !== kw)] : [kw];
}

/** Canonical group key for a keyword (used to de-duplicate signals). */
export function groupKey(keyword: string): string {
  const kw = keyword.toLowerCase();
  return SYNONYM_GROUPS.find((g) => g.includes(kw))?.[0] ?? kw;
}

export interface KeywordMatch {
  keyword: string;
  matchedTerm: string;
  viaSynonym: boolean;
}

/** Bilingual keyword match: returns the actual term found in the text, if any. */
export function matchKeyword(keyword: string, haystack: string): KeywordMatch | null {
  for (const term of synonymsOf(keyword)) {
    if (containsTerm(haystack, term)) {
      return { keyword, matchedTerm: term, viaSynonym: term !== keyword.toLowerCase() };
    }
  }
  return null;
}

/** Detects an explicit mention of the agent's role ("Frontend", "프론트", "DB", ...). */
export function mentionsRole(role: AgentRole, haystack: string): string | null {
  for (const alias of ROLE_ALIASES[role]) {
    if (containsTerm(haystack, alias)) return alias;
  }
  return null;
}

/** Significant tokens for loose overlap checks (Korean >=2 chars, ASCII >=3 chars). */
export function significantTokens(text: string): Set<string> {
  const tokens = normalize(text)
    .split(/[^0-9a-z_가-힣]+/)
    .filter((t) => (/^[a-z0-9_]+$/.test(t) ? t.length >= 3 : t.length >= 2))
    .filter((t) => !STOPWORDS.has(t));
  return new Set(tokens);
}

/** Converts camelCase / PascalCase to snake_case (fullName → full_name). */
export function toSnakeCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[-\s]+/g, "_")
    .toLowerCase();
}

export const SCENARIO_PATTERNS = {
  planTier: /plan_tier|요금제|(^|[^a-z])pro([^a-z]|$)|유료|premium|free\s*(->|→)/i,
  price: /가격|₩|\$\s?\d|price|할인|얼리버드|early.?bird|런칭|launch|출시/i,
  session: /jwt|토큰|token|세션|session|refresh|리프레시/i,
  idType: /bigint|bigserial|(^|[^a-z])serial|auto.?increment|자동\s?증가|정수\s?pk|uuid\s?v7|ulid/i,
  launch: /런칭|launch|출시|일정|릴리스|release/i,
};

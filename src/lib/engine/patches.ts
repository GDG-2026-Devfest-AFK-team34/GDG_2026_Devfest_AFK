import type { Agent, AgentRole } from "@/types/commonground";
import type { DiffChange } from "./diff";
import { SCENARIO_PATTERNS, toSnakeCase } from "./lexicon";

export type Scenario = "rename" | "idType" | "session" | "planTier" | "price" | "schema" | "generic";

export interface PatchContext {
  title: string;
  text: string;
  diff: DiffChange[];
}

const leaf = (key: string) => key.split(".").pop() as string;

/** Picks the dominant change scenario (most specific first). */
export function detectScenario(ctx: PatchContext): Scenario {
  if (ctx.diff.some((d) => d.type === "renamed")) return "rename";
  if (SCENARIO_PATTERNS.idType.test(ctx.text)) return "idType";
  if (SCENARIO_PATTERNS.session.test(ctx.text)) return "session";
  if (SCENARIO_PATTERNS.planTier.test(ctx.text)) return "planTier";
  if (SCENARIO_PATTERNS.price.test(ctx.text)) return "price";
  if (ctx.diff.some((d) => d.type !== "modified" || d.fromKey)) return "schema";
  return "generic";
}

export function buildSuggestedAction(agent: Agent, ctx: PatchContext): string {
  const rename = ctx.diff.find((d) => d.type === "renamed");
  if (rename?.fromKey && rename.toKey) {
    if (agent.role === "frontend") {
      return `UI 컴포넌트 및 타입에서 \`${rename.fromKey}\` 참조를 \`${rename.toKey}\`으로 일괄 갱신`;
    }
    if (agent.role === "testing") {
      return `API 응답 검증 및 E2E 테스트의 \`${rename.fromKey}\` 어설션을 \`${rename.toKey}\`으로 업데이트`;
    }
    if (agent.role === "database") {
      return `컬럼 \`${toSnakeCase(leaf(rename.fromKey))}\` → \`${toSnakeCase(leaf(rename.toKey))}\` 마이그레이션 필요 여부 점검`;
    }
    return `계약 필드 변경(\`${rename.fromKey} → ${rename.toKey}\`) 반영 여부 점검`;
  }
  const scenario = detectScenario(ctx);
  const byScenario: Partial<Record<Scenario, Partial<Record<AgentRole, string>>>> = {
    idType: {
      frontend: "User 타입의 id 필드 타입 및 라우트 파라미터 파싱 갱신",
      backend: "API 응답 id 직렬화와 서비스 계층 id 타입 일괄 변경",
      database: "PK/FK 타입 마이그레이션과 백필 스크립트 작성",
      auth: "JWT sub 클레임 타입 및 토큰 검증 로직 점검",
      testing: "id 타입 어설션 및 픽스처 갱신",
    },
    session: {
      frontend: "401 응답 시 토큰 자동 갱신 후 재요청하는 fetch 래퍼 추가",
      backend: "리프레시 토큰 발급/검증 엔드포인트 추가",
      auth: "액세스·리프레시 토큰 만료 정책과 미들웨어 검증 갱신",
      testing: "토큰 만료·재발급 E2E 세션 시나리오 추가",
    },
    planTier: {
      frontend: "plan_tier 분기에 따른 Pro 배지·업그레이드 배너 UI 추가",
      backend: "Pro 전용 기능 API에 plan_tier 권한 검사 추가",
      database: "users.plan_tier(free/pro) 컬럼 마이그레이션 추가",
      auth: "RBAC 미들웨어에 Pro 권한 검사 추가",
      testing: "Free/Pro 권한별 E2E 접근 제어 테스트 추가",
    },
    price: {
      frontend: "가격표·결제 배너 문구와 런칭 일정 표기 갱신",
      backend: "결제 금액·프로모션 기간 설정값 갱신",
      testing: "결제 금액·프로모션 노출 E2E 어설션 갱신",
    },
  };
  return (
    byScenario[scenario]?.[agent.role] ??
    `"${ctx.title}" 변경 의도에 맞게 ${agent.name} 모듈 로직 및 문서 동기화`
  );
}

function renamePatch(role: AgentRole, from: string, to: string): string {
  const f = leaf(from);
  const t = leaf(to);
  switch (role) {
    case "frontend":
      return `// src/types/user.ts\n- ${f}: string;\n+ ${t}: string;\n\n// ProfileCard.tsx\n- <h2>{user.${f}}</h2>\n+ <h2>{user.${t}}</h2>`;
    case "testing":
      return `- expect(body).toHaveProperty("${f}");\n+ expect(body).toHaveProperty("${t}");\n+ expect(body).not.toHaveProperty("${f}");`;
    case "database":
      return `-- 응답 필드명만 바뀌면 DB 변경 불필요. 컬럼도 맞출 경우:\nALTER TABLE users RENAME COLUMN ${toSnakeCase(f)} TO ${toSnakeCase(t)};`;
    case "backend":
      return `// 전환 기간 dual-field 응답 (v1 클라이언트 보호)\nreturn { ...rest, ${t}: row.${toSnakeCase(t)}, /** @deprecated */ ${f}: row.${toSnakeCase(t)} };`;
    default:
      return `// ${from} → ${to} 참조 검색: grep -rn "\\.${f}\\b" src/`;
  }
}

const SCENARIO_PATCHES: Partial<Record<Scenario, Partial<Record<AgentRole, string>>>> = {
  idType: {
    frontend: `// src/types/user.ts\n- id: string; // UUID\n+ id: number; // BIGINT\nconst userId = Number(params.id);`,
    backend: `return { ...user, id: Number(user.id) }; // 응답 id 타입 변경 → 계약 v3 필요`,
    database: `ALTER TABLE users ADD COLUMN id_new BIGSERIAL;\nUPDATE orders o SET user_id_new = u.id_new FROM users u WHERE o.user_id = u.id;\n-- 공유 결정 dec(UUID) 개정 합의 전에는 적용 보류`,
    auth: `// JWT sub는 RFC 7519상 문자열 — 숫자 PK여도 문자열로 유지\nconst token = await sign({ sub: String(user.id) });`,
    testing: `- expect(body.id).toMatch(/^[0-9a-f-]{36}$/);\n+ expect(typeof body.id).toBe("number");`,
  },
  session: {
    frontend: `if (res.status === 401) {\n  await fetch("/api/auth/refresh", { method: "POST" });\n  return fetch(input, init); // 1회 재시도\n}`,
    backend: `// app/api/auth/refresh/route.ts\nexport async function POST(req: Request) {\n  const rt = await verifyRefreshToken(req);\n  return Response.json({ accessToken: signAccess(rt.sub, "15m") });\n}`,
    auth: `signAccessToken(payload, { expiresIn: "15m" });\nsignRefreshToken(payload, { expiresIn: "14d" });`,
    testing: `test("access token 만료 후 자동 갱신", async ({ page }) => {\n  await page.clock.fastForward("16:00");\n  await expect(page.getByText("세션 만료")).toHaveCount(0);\n});`,
  },
  planTier: {
    frontend: `{user.planTier === "pro" ? <ProBadge /> : <UpgradeBanner href="/pricing" />}`,
    backend: `if (user.planTier !== "pro") {\n  return Response.json({ error: "PRO_REQUIRED" }, { status: 403 });\n}`,
    database: `ALTER TABLE users ADD COLUMN plan_tier text NOT NULL DEFAULT 'free'\n  CHECK (plan_tier IN ('free', 'pro'));`,
    auth: `// middleware.ts\nif (isProRoute(pathname) && token.planTier !== "pro") {\n  return NextResponse.redirect(new URL("/pricing", req.url));\n}`,
    testing: `test("Free 사용자는 Pro 기능에서 403", async ({ request }) => {\n  const res = await request.post("/api/ai/analyze", { headers: freeUser });\n  expect(res.status()).toBe(403);\n});`,
  },
  price: {
    frontend: `export const LAUNCH = { date: "2026-12-19", earlyBirdKRW: 14900, regularKRW: 19000 };\n<PriceTag value={LAUNCH.earlyBirdKRW} strike={LAUNCH.regularKRW} />`,
    backend: `export const PRICING = { regularKRW: 19000, earlyBirdKRW: 14900, earlyBirdHours: 72 };`,
    testing: `await expect(page.getByTestId("price")).toHaveText("₩14,900");`,
  },
};

export function buildSuggestedPatch(agent: Agent, ctx: PatchContext): string {
  const rename = ctx.diff.find((d) => d.type === "renamed");
  if (rename?.fromKey && rename.toKey) return renamePatch(agent.role, rename.fromKey, rename.toKey);
  const scenario = detectScenario(ctx);
  const patch = SCENARIO_PATCHES[scenario]?.[agent.role];
  if (patch) return patch;
  const changed = ctx.diff.filter((d) => d.fromKey || d.toKey).map((d) => `//  - ${d.detail}`);
  return [`// TODO(CommonGround): "${ctx.title}" 반영`, ...changed, `// ${agent.name}: 영향 모듈 수정 → 테스트 → report_completion`].join("\n");
}

const VERIFY_STEP: Record<AgentRole, string> = {
  frontend: "타입체크(tsc) + 영향 화면 스냅샷 확인",
  backend: "계약 테스트로 응답 스키마 검증",
  database: "마이그레이션 dry-run 및 롤백 스크립트 확인",
  auth: "인증/권한 미들웨어 단위 테스트 실행",
  testing: "E2E 스위트 재실행 후 실패 0건 확인",
};

export function buildChecklist(agent: Agent, action: string): string[] {
  return [action, VERIFY_STEP[agent.role], `${agent.name} 단위/통합 검증 실행 후 report_completion 보고`];
}

/** Non-developer follow-ups (B: PMs / solo builders also need marketing & CS sync). */
export function detectStakeholderNotes(text: string): string[] {
  const notes: string[] = [];
  if (SCENARIO_PATTERNS.price.test(text)) {
    notes.push("마케팅: 랜딩·가격표·프로모션 문구와 광고 소재 일괄 갱신");
    notes.push("CS: 가격/환불 FAQ 및 기존 구매자 안내 템플릿 갱신");
  }
  if (SCENARIO_PATTERNS.launch.test(text)) {
    notes.push("PM: 런칭 일정 변경을 공지 채널·로드맵·대기자 메일에 반영");
  }
  if (SCENARIO_PATTERNS.planTier.test(text)) {
    notes.push("CS: Free→Pro 권한 변경 안내 및 기존 사용자 마이그레이션 공지");
  }
  return Array.from(new Set(notes));
}

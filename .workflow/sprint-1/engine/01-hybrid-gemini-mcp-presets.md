# Sprint 1 (Engine): Hybrid Gemini API + MCP Tool API + Scalability Presets

## Goal
Upgrade CommonGround's backend engine and API routes so it maximizes Hackathon Judging scores:
- **A (Works as intended)**: Real `/api/analyze` + `/api/mcp` APIs that never crash even without external env vars.
- **B (User scalability)**: Strong presets & semantic impact rules for BOTH dev teams AND 1–2 person solo builders / PMs.
- **C (Productivity impact)**: Accurate confidence scores, risk level rationale, and concrete code/checklist action patches.

## Deliverables (ONLY inside `src/types/`, `src/data/`, `src/lib/`, `src/app/api/`)
1. **Backwards-compatible types (`src/types/commonground.ts`)**:
   - Keep ALL existing types/fields intact.
   - Add optional fields where helpful (`analysisMode?: "gemini" | "hybrid-deterministic"`, `confidence?: number`, `suggestedPatch?: string` on `AgentImpact`).
2. **Enhanced Semantic Hybrid Engine (`src/lib/impact-engine.ts`)**:
   - Improve Korean + English bilingual token matching, JSON nested key diffing, contract consumer propagation, and decision conflict detection.
   - Compute realistic `confidence` (0–100) and concise actionable `suggestedPatch` / checklist per affected agent.
   - Export an async helper `analyzeChangeImpactWithAI(input)` that:
     - Calls Gemini REST API (`gemini-2.5-flash` via native `fetch`, 8s timeout, JSON response schema) ONLY when `process.env.GEMINI_API_KEY` is non-empty, enriching rationale & affected-agent reasoning.
     - Automatically falls back with zero errors to the deterministic hybrid engine when `GEMINI_API_KEY` is missing or any network/parse error occurs.
3. **Upgrade `src/app/api/analyze/route.ts`**:
   - Use `analyzeChangeImpactWithAI(...)` and return `{ proposal, analysisMode }`.
   - Accept optional `decisions` and `contracts` from request body (falling back to `INITIAL_*` seed data) so live user-edited Shared Memory decisions affect impact analysis.
4. **Create `src/app/api/mcp/route.ts`**:
   - `GET`: returns the 7 CommonGround MCP Tool definitions (`register_agent`, `get_context`, `register_task`, `propose_change`, `get_inbox`, `respond_to_change`, `report_completion`) as valid MCP-compatible JSON + server status.
   - `POST`: accepts `{ tool: string, arguments?: Record<string, unknown> }` and executes clean live responses for `get_context`, `propose_change` (runs real impact engine), `get_inbox`, `respond_to_change`, `report_completion`.
5. **Enrich `src/data/seed.ts`**:
   - Keep all existing exported constants and preset order (`SCENARIO_PRESETS[0]` stays `user.name -> user.fullName`).
   - Ensure at least **4 vivid presets** covering: (1) Dev Team API Breaking Change (`user.name -> user.fullName`), (2) 1–2인 빌더 요금제·권한 정책 변경 (`Free -> Pro`), (3) 비개발/PM 런칭 일정·가격 정책 변경 (마케팅·CS·프론트 영향 / 인증·DB 안전), (4) DB UUID 마이그레이션 결정 충돌.

## Done Criteria
- `npm run typecheck` passes with 0 errors
- `npm run build` succeeds
- Handoff summary (`<=35` lines) written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/engine.md`

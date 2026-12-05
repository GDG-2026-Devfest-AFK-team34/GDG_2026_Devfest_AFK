---
difficulty: medium
provider: claude
---

# P3: Real Live `NEXT_PUBLIC_CG_DATA_SOURCE=api` Frontend+Backend Playwright E2E + Full Verification Suite

## Context
Read `.workflow-runtime/handoffs/engine.md`, `.workflow-runtime/handoffs/backup-agy.md`, `src/features/commonground/client/http-client.ts`, `src/features/commonground/demo/DemoFlow.tsx`, `tests/backend-mcp-verify.mjs`, and `docs/BACKEND_MCP_VERIFICATION.md`.
Stay strictly within `qa` owned paths (`tests/`, `docs/`, `fixtures/`, `scripts/`). Do NOT edit `src/**`.

## Requirements
1. **Expand `tests/backend-mcp-verify.mjs`**:
   - Add assertions verifying:
     - `ContextAck.acknowledgedVersionId` is stored and version-specific.
     - `auto` policy escalation: when a recipient submits `NEEDS_CLARIFICATION` or `POSSIBLE_MISUNDERSTANDING` (e.g. omitting `"관리자"`/`"administrators"`) and then reports `adapted`, server does **NOT** auto-confirm (`status` stays `"reported"`, `auto_policy_escalated` event recorded); when a recipient submits `ACCEPTED` + aligned understanding and reports `adapted`, server confirms with `confirmedBy === "auto_policy"` (and activates with `activatedBy === "auto_policy"` once all required recipients are confirmed).
     - `respond_to_change` combined versioned ack + handshake via MCP (via `scripts/smoke-mcp.mjs`).
2. **Create `tests/e2e-api-mode.mjs` (Playwright Real API-Mode Browser E2E)**:
   - Use pre-installed Playwright (`NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules`, inspect how `tests/e2e-smoke.mjs` loads Playwright and follow the exact same pattern!).
   - Against a Next.js prod server built with `NEXT_PUBLIC_CG_DATA_SOURCE=api`:
     1. Open `/demo` at 1440×900: assert 0 console errors, 0 page errors, 0 failed `/api/v1/*` network responses (>=400); assert the fixture banner (`개발용 fixture 모드`) is **NOT** shown (proving real API mode!).
     2. Click "예시 프로젝트 불러오기" (`post-delete-permission` REQUIREMENT scenario) → assert `POST /api/v1/demo/session` (201) + `GET /api/v1/projects/:id/context` (200) succeed and step 2 renders Intent Diff.
     3. Click impact analysis button → assert `POST /api/v1/changes` + `POST /api/v1/changes/:id/analyze` succeed and findings render with verified evidence quotes and zero `%` accuracy claims.
     4. Click approve button → assert `POST /api/v1/changes/:id/approve` succeeds and recipients / Context Drift (`STALE`/`UNKNOWN`) render.
     5. Follow the link to `/projects/<id>/overview` (or navigate directly with the same browser context cookie) and check `/projects/<id>/contracts` and `/projects/<id>/agents` load cleanly with HTTP 200 and 0 errors!
     6. Test switching to `user-fullname` (`API_CONTRACT`) scenario + `auto` policy toggle (`PATCH /api/v1/projects/:id/settings`) on `/demo` and assert auto-approval triggers cleanly!
3. **Execute All Verification Suites Live**:
   - Build with `NEXT_PUBLIC_CG_DATA_SOURCE=api npm run build`, start isolated prod server (`CG_DATA_DIR=/tmp/cg-qa-p3 setsid npx next start -p 3097`), and run:
     - `BASE_URL=http://127.0.0.1:3097 node tests/backend-mcp-verify.mjs`
     - `BASE_URL=http://127.0.0.1:3097 node scripts/smoke-mcp.mjs`
     - `NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3097 node tests/e2e-api-mode.mjs`
     - `NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3097 node tests/e2e-smoke.mjs`
   - Kill server process group (`kill -- -$PGID`) and verify port 3097 is free.
   - Update `docs/BACKEND_MCP_VERIFICATION.md` (`<= 95` lines) with the fresh verified results (including `e2e-api-mode.mjs` proof, exact pass/fail/skip counts, and honest limitations).
   - Write compact handoff (`<= 25` lines) to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/qa.md`.

   - **Update 4 (`CORE` vs `MINOR` + `DecisionBrief`) Verification**:
     - Verify `post-delete-permission` (`CORE` intent) under `auto` policy STOPS at `analyzed` with `decisionBrief` + `permission_matrix` preview and waits for 1 human approval, whereas `user-fullname` (`MINOR` intent) under `auto` policy auto-approves immediately (`decidedBy === "auto_policy"`).
     - Note: `/demo` now defaults to `auto` policy (`a4951bc`), so in `tests/e2e-api-mode.mjs` verify `post-delete-permission` stops at `DecisionBriefCard` for 1 human approval, and `user-fullname` auto-approves!

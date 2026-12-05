# N4: Comprehensive Backend & MCP Verification Suite (U01-U08, I01-I15, 2-Client MCP) (CG-12)

## Goal
Verify every SDD invariant (`U01–U08`, `I01–I15`), 15:01 Product Direction features (Intent Diff `REQUIREMENT`, Context Drift `SYNCED/STALE/UNKNOWN`, Semantic Handshake, `manual`/`auto` policy), and 2-client MCP smoke test against a live production build.

## Owned Paths ONLY
- `tests/**`, `fixtures/**`, `docs/**` (NEVER edit `src/**` or `package.json`).

## Deliverables
1. **`tests/backend-mcp-verify.mjs`**:
   - Runs against `BASE_URL` (default `http://127.0.0.1:3098`) using native `fetch` (Node 26 built-in!).
   - Verifies:
     - `GET /api/v1/health` returns 200
     - Demo session isolation: two separate `POST /api/v1/demo/session` calls produce distinct `projectId`s & cookies; mutating demo 1 does not leak into demo 2
     - `U01–U07`: Fixture A (`user.read` → Frontend/Backend/Testing `affected`, Auth `no_evidence`, Export `unknown`), Fixture B (`amount` 원→천 원 semantic impact), Fixture C (`post.delete` `REQUIREMENT` Intent Diff without schema change!), `$ref` → `422`, `>30k` chars → `413`
     - `I01–I15`: stale analysis `409` after `PATCH /changes/:id`, idempotent approve (same key → no duplicate recipients; different body → `409 IDEMPOTENCY_MISMATCH`), double approve on same contract → `409 APPROVED_CHANGE_EXISTS`, approve keeps `activeVersionId` unchanged, unconfirmed activate → `409 RECIPIENTS_NOT_CONFIRMED` + `activation-readiness` returns blockers, report edit invalidates `confirmed` (`U08`), cross-project access → `404`, agent calling approve → `403`, `GET /inbox` pure read (status stays `pending`, no new `event_seq`), `GET /events?afterCursor=` monotonic order
     - Approval Policy `PATCH /api/v1/projects/:id/settings` (`manual` ↔ `auto`) + Context Drift (`STALE → SYNCED`) + Semantic Handshake (`ACCEPTED` + `NEEDS_CLARIFICATION` + `resolveHandshake`)
   - Also invokes `scripts/smoke-mcp.mjs` against the same live server!
2. **Execute live verification** on a temporary prod server (`PORT=3098`, cleanly killed via process group!) running BOTH `tests/backend-mcp-verify.mjs` AND `tests/e2e-smoke.mjs`!
3. **`docs/BACKEND_MCP_VERIFICATION.md`**:
   - Concise factual report (`<= 80` lines) with exact executed commands, pass/fail matrix, any real gaps/limitations honestly noted (e.g., file-backed store vs Supabase env), and `NEXT_PUBLIC_CG_DATA_SOURCE=api` integration checklist for Frontend.

## Done Criteria
- `tests/backend-mcp-verify.mjs` exits `0` against live prod server on `:3098`
- `scripts/smoke-mcp.mjs` exits `0` against live prod server on `:3098`
- Concise `<= 25` line handoff written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/qa.md`

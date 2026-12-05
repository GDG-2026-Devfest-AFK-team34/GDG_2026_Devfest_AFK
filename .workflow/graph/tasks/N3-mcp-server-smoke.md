# N3: Stateless MCP Server (`/api/mcp`, 12 Agent Tools) + 2-Client Live Smoke (CG-09 · Native AGY)

## Goal
Upgrade `src/server/mcp/` and `src/app/api/mcp/route.ts` so the MCP endpoint directly invokes `src/server/services/` (`INV-01`) with real Bearer Token `AuthContext` (`INV-09`), exposing ONLY the 12 agent-safe tools (including Context Drift & Semantic Handshake) and proving 2 independent MCP clients work end-to-end.

## Owned Paths ONLY
- `src/server/mcp/**`, `src/app/api/mcp/route.ts`, `scripts/smoke-mcp.mjs`

## Deliverables
1. **`src/server/mcp/tools.ts` & `src/server/mcp/handler.ts`**:
   - Define 12 MCP tools with strict JSON Schema inputs (mutating tools accept `idempotencyKey`):
     1. `register_agent`
     2. `get_context` (returns active intents, pending approved candidates, tasks, and agent's Context Drift status `SYNCED/STALE/UNKNOWN`)
     3. `register_task`
     4. `propose_change` (supports both `API_CONTRACT` and `REQUIREMENT` intents!)
     5. `analyze_change`
     6. `get_inbox` (pure read — NEVER flips `pending` to `acknowledged`!)
     7. `acknowledge_intent` (explicit version-specific acknowledgement for Context Drift `SYNCED`)
     8. `submit_handshake` (Semantic Handshake: `understoodIntent`, `affectedTasks`, `plannedChanges`, `concerns`, `responseStatus: ACCEPTED|NEEDS_CLARIFICATION|OBJECTED`)
     9. `respond_to_change` (`acknowledge | start | block | resume`)
     10. `report_completion` (`targetContractVersionId`, `resolution`, `summary`, `changedPaths`, `testCommand`, `testOutputExcerpt`, `limitations`)
     11. `get_change`
     12. `get_updates` (`afterCursor`, `limit` using monotonic `event_seq`)
   - **HARD SECURITY INVARIANT (`INV-09`)**: NEVER register or allow `approve`, `reject`, `cancel`, `confirm`, `request_changes`, or `activate` in MCP!
   - Directly call `src/server/services/*` — NEVER HTTP-call `/api/v1/*`.
   - Format tool results with both `structuredContent` and human-readable `content: [{ type: "text", text }]`. Map `DomainError` cleanly to `{ isError: true, structuredContent: { error: { code, message, retryable } }, content: [...] }` — NEVER leak internal stack traces or tokens.
2. **`src/app/api/mcp/route.ts`**:
   - `GET`: returns public MCP discovery metadata (`server`, `protocolVersion`, `toolCount: 12`, `tools` list, `authScheme: "Bearer <AGENT_TOKEN>"`, Antigravity `serverUrl` setup snippet).
   - `POST`: supports JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`).
     - `initialize`, `ping`, `tools/list` work cleanly (returning exact 12 agent tools); `tools/call` enforces `Authorization: Bearer <AGENT_TOKEN>` via `resolveAgentBearerAuth(request)` → returns `401` JSON-RPC error on missing/invalid/revoked token!
3. **`scripts/smoke-mcp.mjs`**:
   - Self-contained Node ESM smoke test accepting `BASE_URL` (default `http://127.0.0.1:3098`).
   - Tests:
     1. `tools/list` contains all 12 agent tools and **0** owner-only tools (`approve/confirm/activate/reject/cancel`).
     2. Invalid/missing Bearer token on `tools/call` is rejected (`401`).
     3. Bootstraps Project 1 (Owner + Client A Backend + Client B Frontend) & Project 2 (Client C) via `/api/v1/dev/bootstrap`.
     4. Client A calls `propose_change` + `analyze_change` via MCP; Owner approves via REST `/api/v1/changes/:id/approve`.
     5. Client B calls `get_inbox` via MCP → confirms item is returned AND status remains `pending` (pure read!).
     6. Client B calls `acknowledge_intent` + `submit_handshake(ACCEPTED)` + `respond_to_change(acknowledge)` + `report_completion` via MCP → verifies state updates in `GET /api/v1/changes/:id`!
     7. Client B attempts `respond_to_change` on Client A's recipient → rejected (`isError: true`, `403/404`).
     8. Client C (Project 2 token) attempts `get_change` on Project 1's change → rejected (`isError: true`, `404`).
   - Exits `0` only if ALL assertions pass.

## Done Criteria
- `npm run typecheck && npm run build` pass with 0 errors
- `node --check scripts/smoke-mcp.mjs` passes
- Concise `<= 25` line handoff written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/backup-agy.md`

---
difficulty: hard
provider: agy
---

# P2: Extend MCP `respond_to_change` (Versioned Ack + Handshake) + Client Setup Guide + 2-Client REQUIREMENT Smoke

## Context
Read `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/engine.md`, `src/server/mcp/tools.ts`, `src/server/mcp/handler.ts`, `src/app/api/mcp/route.ts`, and `scripts/smoke-mcp.mjs`.
Stay within owned paths (`src/server/mcp/`, `src/app/api/mcp/`, `docs/`, `scripts/`). Do NOT modify `src/features/commonground/**` or `src/components/**`.

## Requirements (from Lead MCP Request & Product Direction Update §6)
1. **Extend `respond_to_change` MCP tool (`src/server/mcp/tools.ts` & `src/server/mcp/handler.ts`)**:
   - Keep exact 12 agent tools (zero owner tools `INV-09`).
   - Add optional properties to `respond_to_change`:
     - `targetVersion` (`integer >= 1`)
     - `targetVersionId` (`string`, 1..128)
     - `handshake`: optional object `{ understoodIntent, affectedTasks?, plannedChanges?, concerns?, responseStatus }` (`ACCEPTED | NEEDS_CLARIFICATION | OBJECTED`).
   - Behavior in `handler.ts`:
     - Pass `targetVersion` and `targetVersionId` to `respondToChange(..., { action, expectedRevision, reason, targetVersion, targetVersionId, source: "mcp" }, idempotencyKey)`.
     - If `handshake` is provided alongside `action: "acknowledge"` (or `"start"`/`"resume"`), immediately invoke `submitHandshake` on the updated recipient (using the new `recipient.revision` and `targetVersion ?? recipient.acknowledgedVersion ?? 2`, with `source: "mcp"`, and deterministic derived idempotency key if `idempotencyKey` was supplied) so an agent can complete versioned acknowledgement + semantic handshake in one `respond_to_change` tool call!
     - Keep standalone `acknowledge_intent` and `submit_handshake` tools working identically.
2. **Create `docs/MCP_CLIENT_SETUP.md`**:
   - Write a crisp, practical, copy-pasteable guide (Korean + English identifiers) for Team 34 and judges:
     - Endpoint: `GET/POST <BASE_URL>/api/mcp` (Stateless Streamable JSON-RPC 2.0, `Authorization: Bearer <AGENT_TOKEN>`).
     - Exact JSON config snippets for:
       1. **Antigravity (`mcp_config.json` with `serverUrl` + `headers`)**
       2. **Claude Code (`claude mcp add --transport http commonground <URL> --header "Authorization: Bearer <TOKEN>"`)**
       3. **Cursor / Generic Remote MCP Client**
     - Quick 2-client demo commands using `POST /api/v1/dev/bootstrap` and `scripts/smoke-mcp.mjs`.
     - Table of all 12 agent-only tools + explicit list of owner-only actions forbidden on MCP (`INV-09`).
     - Honest limitations: persistent inbox + explicit polling (`get_inbox`, `get_updates`) — does NOT claim automatic push/wake of inactive agents; project-scoped Bearer tokens.
3. **Upgrade `scripts/smoke-mcp.mjs`**:
   - Add a real **`post.delete` (`REQUIREMENT`) 2-client scenario** testing:
     - Client A (`agent-backend`) proposes & analyzes natural-language `REQUIREMENT` change (`"Only authors and administrators can delete posts."`)
     - Owner approves via REST
     - Client B (`agent-frontend`) calls `respond_to_change` with `action: "acknowledge"`, `targetVersion: 2`, AND `handshake: { understoodIntent: "...", plannedChanges: [...], responseStatus: "ACCEPTED" }` in a single MCP tool call!
     - Verify `ContextAck.acknowledgedVersionId` is populated, drift transitions `STALE -> SYNCED`, handshake alignment verdict is returned, and `report_completion` produces `reportHash`.

## Verification
- Run `npm run typecheck && npm run build && node --check scripts/smoke-mcp.mjs`.
- Launch isolated prod server (`CG_DATA_DIR=/tmp/cg-p2-mcp setsid npx next start -p 3095`), run `BASE_URL=http://127.0.0.1:3095 node scripts/smoke-mcp.mjs`, verify ALL assertions PASS, then kill the server process group (`kill -- -$PGID`) and verify port 3095 is free.
- Write compact handoff (`<= 25` lines) to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/backup-agy.md`.

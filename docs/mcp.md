# CommonGround MCP: connecting coding agents

Remote MCP endpoint for independent coding agents working on the same CommonGround project.

- **Endpoint:** `POST {APP_ORIGIN}/api/mcp` (stateless JSON-RPC 2.0 over HTTP, no session id)
- **Auth:** `Authorization: Bearer <agent token>`. A browser session cookie is never accepted here.
- **Discovery:** `GET /api/mcp` returns the tool list and which backend is active (`durable-postgres` or `in-memory-prototype`).

The endpoint has two backends, selected at runtime:

| `DATABASE_URL` | Backend | State |
| --- | --- | --- |
| set | `src/server/mcp/durable.ts` on `createBackend()` (the same services as `/api/v1`) | Postgres, survives restarts and is shared by every instance |
| unset | `src/server/mcp/handler.ts` | in-memory prototype, lost on restart |

Everything below describes the durable backend.

## Tools

| Tool | Service it calls | Notes |
| --- | --- | --- |
| `register_agent` | `projectWrites.registerAgent` | Sets this agent's display name and program |
| `get_context` | `reads.context` + `writes.inbox` | Intents with versions, tasks, agents, this agent's drift (`SYNCED` / `STALE` / `UNKNOWN`), open request count |
| `register_task` | `projectWrites.createTask` | Owner is always the calling agent |
| `propose_change` | `writes.propose` | `API_CONTRACT` (structured) or `REQUIREMENT` (plain text). Result is a draft |
| `analyze_change` | `writes.analyze` | Only the proposing agent. A provider failure is an error, never a made-up result |
| `get_change` | `reads.change` | Change, previous content, latest analysis, the caller's own request |
| `get_inbox` | `writes.inbox` | Persisted requests addressed to this agent, with target version and proposed content |
| `respond_to_change` | `writes.respond` | `acknowledge` needs the exact `targetVersionId` and a handshake; `start`, `block`, `resume` |
| `acknowledge_intent` | `writes.acknowledgeActive` | Explicit acknowledgement of the active version of an intent |
| `report_completion` | `writes.report` | Implementation and test evidence. `reported` is not `confirmed` |
| `get_updates` | `reads.events` | Audit events after a cursor. Project-wide, the same view as `GET /api/v1/events` |

Not tools, by design: approve, reject, confirm a report, request changes, resolve a handshake, activate.
These are owner decisions. The services also reject them for an agent credential, so a client that
guesses a tool name gets `NOT_FOUND` and a direct service call gets `FORBIDDEN`.

Reading is never an acknowledgement. `get_context` and `get_inbox` leave drift untouched; only
`respond_to_change` (acknowledge) or `acknowledge_intent` records one, and it is tied to a version id.

MCP does not wake an inactive agent. State is a persisted inbox; agents poll it with explicit tool calls
before starting a task and at checkpoints.

Writes accept an optional `idempotencyKey`. Send the same key again only to retry a call whose result
you did not see: the stored result is returned. Without a key every call is a new request that acts
on the current state (state-changing tools still check `expectedRevision`).

## Getting an agent token

Tokens are issued by the project owner and are scoped to one project and one agent. The raw token is
shown once; only an HMAC-SHA256 digest is stored (`cg.credentials.token_hash`).

```bash
# 1. Owner session (sets the HttpOnly cg_session cookie)
curl -sS -c cookies.txt -X POST "$APP_ORIGIN/api/v1/demo/session" \
  -H "Origin: $APP_ORIGIN" -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" -d '{"scenarioKey":"post-delete-policy"}'

# 2. Issue a token for an existing agent ({"agentId": "..."}) or a new one
curl -sS -b cookies.txt -X POST "$APP_ORIGIN/api/v1/agents/credentials" \
  -H "Origin: $APP_ORIGIN" -H "Content-Type: application/json" \
  -d '{"displayName":"Frontend agent","program":"claude-code"}'
# -> {"data":{"projectId":"...","agentId":"...","token":"cg_agent_...","expiresAt":"..."}}
```

`Origin` must equal the origin the server sees (`APP_ORIGIN`). An agent token cannot call this endpoint.

Only a call that carries the token in the `Authorization` header is recorded as real agent activity
(`mcp` or `agent_rest`). An agent token placed in a browser session with `POST /api/v1/session/connect`
is recorded as `browser_simulated`, and the dashboard shows it as simulated.

## Client setup

Keep the token in an environment variable. Do not commit it.

**Claude Code**

```bash
claude mcp add --transport http commonground "$APP_ORIGIN/api/mcp" \
  --header "Authorization: Bearer $CG_AGENT_TOKEN"
```

or a project `.mcp.json`:

```json
{
  "mcpServers": {
    "commonground": {
      "type": "http",
      "url": "https://YOUR-DEPLOYMENT/api/mcp",
      "headers": { "Authorization": "Bearer ${CG_AGENT_TOKEN}" }
    }
  }
}
```

**Cursor** (`.cursor/mcp.json`, format from Cursor's MCP documentation; not connected in this branch):

```json
{
  "mcpServers": {
    "commonground": {
      "url": "https://YOUR-DEPLOYMENT/api/mcp",
      "headers": { "Authorization": "Bearer your-agent-token" }
    }
  }
}
```

**Any other client** that supports remote HTTP MCP servers: URL `…/api/mcp`, one static header
`Authorization: Bearer <token>`. Only Claude Code has actually been connected (see Verification).

**Raw JSON-RPC**

```bash
curl -sS "$APP_ORIGIN/api/mcp" -H "Content-Type: application/json" \
  -H "Authorization: Bearer $CG_AGENT_TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_inbox","arguments":{}}}'
```

Suggested instruction for the agent: "Before starting a task and at meaningful checkpoints, call
`get_context` and `get_inbox`. For each pending request, `respond_to_change` with `acknowledge`, the
exact `targetVersionId` and your understanding and plan; then `start`, and `report_completion` with
evidence."

## Deployment checklist

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | for durable mode | Server-only Postgres connection string. Apply `supabase/migrations/202612050001_intent.sql` first |
| `APP_ORIGIN` | yes in production | Exact public origin; owner writes are rejected unless `Origin` matches |
| `TOKEN_HASH_SECRET` | set it in production | At least 16 characters; keep it identical across deploys and instances, or issued tokens stop resolving. If it is missing the server only logs a warning and uses a development secret that is public in the source |

| `GEMINI_API_KEY` | for analysis | Provider key for the analysis engine. Without it `analyze_change` and `POST /changes/:id/analyze` answer `AI_UNAVAILABLE` |
| `GEMINI_MODEL`, `AI_REQUEST_TIMEOUT_MS` | optional | Engine defaults are in `src/server/analysis/gemini.ts` |

The impact analyzer is wired in `src/server/services/integration.ts` through
`src/server/analysis/impact-analyzer.ts`, an adapter over the analysis engine in `src/server/analysis/`:

- `API_CONTRACT` changes go through the engine's `analyzeImpact` (structural diff, rules, model).
- `REQUIREMENT` changes are plain text, which the engine's contract parser does not accept. The adapter
  sends them to the same model with a requirement instruction and checks the answer with the engine's
  citation validator. The services verify every citation again.
- The engine supports a subset of JSON Schema keywords and the methods GET, POST, PUT, PATCH and
  DELETE. A contract outside that subset (for example the `format` keyword, as the
  `user-name-to-full-name` demo contract uses, or a `HEAD` route) is answered with
  `UNSUPPORTED_CONTRACT`; the adapter does not rewrite the contract to make it pass.
- Known limitation: for `REQUIREMENT` changes all task texts go into one model prompt, so a hostile
  task description could try to steer another task's verdict. Citations are verified; verdicts are
  not. Treat verdicts as advisory.

The adapter has only been run with a stand-in model. It has never called the real provider.

With `DATABASE_URL` set, the prototype route files under `src/app/api/v1/` forward each request to the
durable handler (`src/app/api/v1/_lib/durable.ts`), because Next.js prefers a specific route file over
the catch-all. Without it they keep serving the in-memory prototype.

## Verification

```bash
npm test                                   # includes tests/mcp-durable.test.ts (PGlite)
DATABASE_URL=... npm run start             # then, against that server:
node scripts/smoke-mcp-durable.mjs http://localhost:3000
```

`tests/mcp-durable.test.ts` runs two agent clients on one project through the real services and
migration: propose, analyze (injected analyzer double), owner approval, inbox, version-specific
acknowledgement with handshake, clarification and owner answer, start, report with evidence, and
checks that reported is not confirmed, that an agent cannot approve, confirm, impersonate another
agent, or reach another project.

### Connection test with real clients (2026-12-05 16:50 KST)

Two separate Claude Code CLI processes (`claude -p --mcp-config <file> --strict-mcp-config`), each with
its own agent token, against `next start` with `DATABASE_URL` pointing at Postgres 17:

1. Client B (Backend agent): `get_context`, then `propose_change` with the requirement change
   "Only authors and administrators can delete posts." Answer: `PROPOSED <change id> draft`.
2. Client A (Frontend agent, different process and credential): `get_context`, `get_updates`,
   `get_change`, `get_inbox`. Answer: `SEEN <same change id> proposer=<Backend agent id> status=draft
   drift=UNKNOWN inbox=0`.
3. The `cg.changes` row has `proposer_agent_id` equal to the Backend agent and `status = draft`.

Not exercised with real clients: approval, inbox delivery, acknowledgement and report. They need a
successful analysis, which needs a provider key. That path is covered by `tests/mcp-durable.test.ts`
with an injected analyzer double.

## Limitations

- No push or wake-up. Polling only.
- The analysis path has not been run against the real provider (no key on the test host), so the HTTP
  smoke stops at `AI_UNAVAILABLE`. Approval and everything after it are covered by tests with a
  stand-in model (`tests/analyzer-bridge.test.ts`, `tests/mcp-durable.test.ts`).
- No endpoint to revoke or rotate a token yet (`cg.credentials.revoked_at` exists and is honoured).
- Demo projects and their tokens expire after two hours.
- The web UI has no button for issuing agent tokens; use the REST call above.
- `POST /agents/credentials` and `POST /demo/session` are not idempotent: a retried call creates another
  agent or another demo project. Expired demo projects are not cleaned up.
- `demo/session` and `session/connect` have no Origin check of their own; they rely on the CORS
  preflight forced by the required `Idempotency-Key` header.
- Prototype-only routes (`/api/v1/dev/bootstrap`, `POST /recipients/:id/handshake`, auto approval
  policy) do not exist in the durable API and answer `NOT_FOUND` or `INVALID_INPUT` in durable mode.

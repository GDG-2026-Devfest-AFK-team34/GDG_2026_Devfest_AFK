# Backend & MCP Verification (N4 / CG-12)

HEAD `1b3cb4c` · prod build (`next start`, `:3098`) · isolated `CG_DATA_DIR=/tmp/cg-qa-n4` · AI key unset (`engine: hybrid-rule-v1`).

## Commands executed
```bash
npm run typecheck && npm run build
CG_DATA_DIR=/tmp/cg-qa-n4 setsid npx next start -p 3098 &          # killed via `kill -- -PGID` afterwards
BASE_URL=http://127.0.0.1:3098 node tests/backend-mcp-verify.mjs   # also spawns scripts/smoke-mcp.mjs
BASE_URL=http://127.0.0.1:3098 node scripts/smoke-mcp.mjs
NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3098 node tests/e2e-smoke.mjs
```
Results: backend-mcp-verify **exit 0** (25 PASS · 0 FAIL · 4 SKIP) · smoke-mcp **exit 0** (8/8) · e2e-smoke **exit 0** (11 pass, 0 xfail).

## Pass / fail matrix (`tests/backend-mcp-verify.mjs`)
| ID | Check | Result |
| --- | --- | --- |
| HEALTH | `GET /api/v1/health` 200 | PASS |
| DEMO-ISO | 2 demo sessions: distinct projectId + HttpOnly cookie; demo1 mutation absent in demo2; cross-cookie → 404 | PASS |
| U01/U05 | Fixture A: FE/BE/Testing `affected`, Auth `no_evidence`, Export `unknown`; verified quote/hash/line; no `%` | PASS |
| U02 | additive-only change does not mark all tasks affected | PASS |
| U06 | Fixture B `amount` 원→천 원 (description only): semantic impact + question | PASS |
| U-REQ | Fixture C `post.delete` REQUIREMENT Intent Diff, no schema paths, 4/4 tasks covered | PASS |
| U07 | `$ref` and depth>5 → `422 UNSUPPORTED_CONTRACT` | PASS |
| LIMIT-413 | snippet >4000 / total >30000 chars → `413 INPUT_TOO_LARGE` | PASS |
| I01 | PATCH after analysis → re-analyze; approve with old `analysisId` → 409 stale | PASS |
| I02/I03 | same key+body idempotent (no dup recipients, 0 new events); different body → `409 IDEMPOTENCY_MISMATCH` | PASS |
| I04 | second approve on same contract → `409 APPROVED_CHANGE_EXISTS` | PASS |
| I06 | unconfirmed activate → `409 RECIPIENTS_NOT_CONFIRMED`; `activation-readiness` blockers | PASS |
| I09 | cross-project change/context/task access → 404 | PASS |
| I10 | agent token on approve/reject/cancel/activate/settings → `403 FORBIDDEN` | PASS |
| I11 | agent B respond/report on agent A recipient → 403/404 | PASS |
| I12 | task created after analysis → approve 409 (`CONTEXT_CHANGED`/stale) | PASS |
| I13 | report edit after `activated` → `409 INVALID_STATE` | PASS |
| I14 | bad recipient plan → 4xx, 0 partial recipients | PASS |
| I15/INV-05 | `GET /inbox` pure read (stays `pending`, 0 new events); `GET /events?afterCursor=` monotonic, exact suffix | PASS |
| U08/I07 | reported ≠ confirmed; wrong hash 409; report edit after confirm → back to `reported`, old hash 409 | PASS |
| POLICY | `PATCH settings` manual↔auto (invalid → 400); auto approves on owner analysis, not activated; manual stays `analyzed` | PASS |
| DRIFT | MCP: ack v1 `SYNCED` → v2 approved `STALE` → ack v2 `SYNCED`; never acked `UNKNOWN` | PASS |
| HANDSHAKE | `NEEDS_CLARIFICATION` → owner `resolveHandshake` → `ACCEPTED`; submit before ack rejected; agent resolve 403 | PASS |
| ACTIVATE | all confirmed → activate → `contract-user-read-v2` active | PASS |
| MCP-2CLIENT | `scripts/smoke-mcp.mjs` 8/8 (12 tools, 0 owner tools, 401/403, cross-agent/project rejected) | PASS |
| U03, U04 | AI output with foreign/duplicate taskId; fabricated quote | SKIP |
| I05, I08 | approve rollback on insert failure; `ACTIVE_VERSION_CHANGED` | SKIP |

## Limitations (honest)
- **SKIPs are not passes**: U03/U04 need injected AI output (server ran the rule engine, `aiConfigured=false`, so Gemini path is unexercised); I05/I08 need DB fault injection / an out-of-band active-version change. Not reachable over public HTTP.
- Store is **file-backed** (`CG_DATA_DIR`, default `/tmp/commonground-v1-store`), not Supabase; nothing here proves Postgres constraints/RLS or serverless (Vercel) persistence — `/tmp` is ephemeral there.
- Concurrency (I04 race, I13 lock) was tested sequentially, not with parallel requests.
- Demo sessions return only the owner cookie (no agent tokens), so agent flows were verified on `POST /dev/bootstrap` projects; `/dev/bootstrap` is open unless `DEMO_ENABLED=false` (do not leave enabled for a public deploy if abuse matters).
- Observed behavior worth knowing: `submit_handshake` needs a prior `acknowledge`; a vague handshake (`"ok"`) is flagged as needing owner review and blocks activation (works as designed, UI should surface it); with policy `auto`, an owner-initiated analyze auto-approves immediately.
- Productivity numbers are not measured here (INV-12).

## `NEXT_PUBLIC_CG_DATA_SOURCE=api` integration checklist (Frontend)
1. Set `NEXT_PUBLIC_CG_DATA_SOURCE=api` (leave `NEXT_PUBLIC_CG_API_BASE=""` for same-origin); no secret in `NEXT_PUBLIC_*`.
2. Start with `POST /api/v1/demo/session` (`credentials: "include"`) → store `projectId` + `defaultProposal`; never send projectId/role as auth.
3. Flow: `POST /changes` → `POST /changes/:id/analyze` → `POST /changes/:id/approve` (needs `expectedRevision`, `analysisId`, full `recipientPlan`/`excludedFindings` coverage) → … → `activate`. Each returns `ChangeDetail` in `data`.
4. Send `Idempotency-Key` on every mutation; handle `409` codes: `STALE_ANALYSIS`, `CONTEXT_CHANGED`, `APPROVED_CHANGE_EXISTS`, `IDEMPOTENCY_MISMATCH`, `RECIPIENTS_NOT_CONFIRMED`, `INVALID_STATE`; `413/422` for input limits.
5. Render verdicts as 4 states (`affected|possible|no_evidence|unknown`), no `%`; show `analysis.state:"failed"` honestly; drift `SYNCED|STALE|UNKNOWN`.
6. Poll `GET /events?afterCursor=<nextCursor>` and `GET /inbox` freely (pure reads).
7. Demo cannot exercise agent-side actions from the browser (no agent tokens) — show agent steps as simulated or use MCP.
8. Re-run: `BASE_URL=<url> node tests/backend-mcp-verify.mjs`.

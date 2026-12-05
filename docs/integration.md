# CommonGround durable intent integration checkpoint

The existing Next.js application and unversioned prototype `/api/analyze` are unchanged. This checkpoint introduces the versioned contracts for the durable MVP; the prototype's localStorage and analysis fallback are not the durable implementation. The team has four members; no additional QA owner is assumed.

- **Frontend:** use `src/domain/api.ts` for REST DTOs and `src/domain/demo.ts` for fixture inputs. Use `previousContent` and `change.proposedBody` for Intent Diff; use `ContextDTO.drift` and recipient `handshake` for status. `alignmentStatus: null` means not evaluated. Do not ship fixture verdicts as analysis results.
- **AI:** implement `ImpactAnalyzer` in your analysis module. Branch on `snapshot.intentType`; requirement content is plain text, and task descriptions are available as `@task-description` evidence. Return `{ model, result }` supporting `AbortSignal`. Do not manufacture a successful result.
- **MCP/auth:** implement `AuthAdapter` in `src/domain/api.ts`; wire it and the analysis adapter in `src/server/services/integration.ts`. Both transports use `createBackend`'s `reads`, `writes`, and `projectWrites` directly. Use `seedDemo` in the same transaction as credential creation. Do not expose owner decisions as tools. Label browser-simulated agent actions separately; never set agent identity from a user-provided request field.
- **Lead:** owns domain exports, durable persistence, REST, shared dependencies, integration and regression testing. Coordinate breaking contract changes before modifying these interfaces.

## Durable HTTP contract

All paths are relative to `/api/v1`. Responses use `Success<T>` or `ApiError`; writes require `Idempotency-Key`. Route IDs are UUIDs. Cookies are same-origin; the auth adapter owns creation, origin checks, expiry and secure cookie flags. A report uses the flattened `ReportSchema`. Request-changes requires the current `reportHash`, like confirmation.

- `POST /demo/session` → `DemoSessionDTO` (default `post-delete-policy`; also `user-name-to-full-name` and `amount-unit`)
- `POST /session/connect` → `{ projectId }`
- `GET /projects/:projectId/context` → `ContextDTO`
- `POST /agents/register` → `AgentDTO`
- `POST /tasks`, `PATCH /tasks/:taskId` → `TaskSnapshot`
- `GET /contracts/:contractId` → `ContractDTO`
- `POST /intents` → `ContractDTO` (initial version; owner only)
- `POST /intents/:intentId/acknowledge` → explicit acknowledgement of the currently active version
- `POST /changes`, `PATCH /changes/:changeId` → `ChangeDTO`
- `GET /changes/:changeId` → `ChangeDetailDTO`
- `POST /changes/:changeId/analyze` → `AnalysisDTO`
- `POST /changes/:changeId/approve` → `ApprovalDTO` (candidate + recipients; active pointer unchanged)
- `POST /changes/:changeId/{reject,cancel,activate}` → `ChangeDTO`
- `GET /inbox?limit=…` → `InboxDTO` (pure read)
- `POST /recipients/:recipientId/{respond,report,confirm,request-changes}` → `RecipientDTO`
- `GET /changes/:changeId/activation-readiness` → `{ ready, blockers }` (owner)
- `POST /recipients/:recipientId/handshake/resolve` → owner answer; the recipient stays blocked until it submits a revised, accepted handshake
- `PATCH /projects/:projectId/settings` → supports `manual` only; returns an explicit error for `auto`. Automatic confirmation and activation would conflict with the current owner-only invariant. Fixture policy behavior is not a server capability.
- `GET /events?afterCursor=…&limit=…` → `EventsDTO`
- `GET /health` → `{ status: "ok" }` (liveness, not database readiness)

`contractId`, `baseVersionId` and `proposedBody` are retained for compatibility. Either a structured `API_CONTRACT` or a text `REQUIREMENT` uses that workflow. The default demo seeds four synthetic agents with registered task descriptions, not fabricated code evidence. When approving the default demo, use actual analysis findings, not the fixture expectations. An approved candidate is the comparison target for drift, but it is **not** the active policy until owner activation. Inbox reads never acknowledge. `respond` with `action: "acknowledge"` requires the exact candidate `targetVersionId` and a `handshake`; disagreements stay blocked until an updated plan is accepted. Reporting and owner confirmation remain separate.

Deployment: apply `supabase/migrations/202612050001_intent.sql` with the migration owner. Supply a server-only `DATABASE_URL` using a database role explicitly granted access to the private `cg` schema and appropriate RLS policies (or its trusted owner), plus `APP_ORIGIN` and member-owned auth/AI settings. No direct browser DB access is granted. Without auth/DB, versioned REST fails closed except liveness; without the analyzer, analysis records `AI_UNAVAILABLE`. Run `npm test`, `npm run typecheck`, and `npm run build` before deploying. The DB test uses disk-backed embedded PostgreSQL and injected test analysis; it is not a Supabase deployment or Gemini smoke test.

The existing `/demo` HTTP client uses the server-issued intent/version identifiers, and REST maps requirement documents and dashboard details at the transport boundary. MCP continues to use canonical services, not these browser projections. The existing `/api/mcp` on `main` remains the separate in-memory prototype until the MCP owner wires the durable services. Handshake alignment remains `null` until the AI adapter supplies advisory semantic checks.

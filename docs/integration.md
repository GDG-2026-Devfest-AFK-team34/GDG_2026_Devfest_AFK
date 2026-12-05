# CG-01: CommonGround integration checkpoint

The existing Next.js application and unversioned prototype `/api/analyze` are unchanged. This checkpoint introduces the versioned contracts for the durable MVP; the prototype's localStorage and analysis fallback are not the durable implementation. The team has four members; no additional QA owner is assumed.

- **Frontend:** use `src/domain/api.ts` for REST DTOs and `src/domain/demo.ts` for local fixtures. Only `/api/v1/health` is live at this checkpoint. Do not ship fixture verdicts as analysis results.
- **AI:** implement `ImpactAnalyzer` in your analysis module. It receives an immutable `AnalysisSnapshot` and an `AbortSignal` and returns `{ model, result }`. Reject provider or evidence-validation failures; do not manufacture a successful result.
- **MCP/auth:** resolve the canonical `AuthContext` in `src/domain/contracts.ts` and implement `AuthAdapter` in `src/domain/api.ts`. Call `ProjectService`, `ChangeService` and `RecipientService` directly, not REST. Do not expose owner decisions as tools.
- **Lead:** owns domain exports, durable persistence, REST, shared dependencies, integration and regression testing. Coordinate breaking contract changes before modifying these interfaces.

## Durable HTTP contract

All paths are relative to `/api/v1`. Responses use `Success<T>` or `ApiError`; writes require `Idempotency-Key`. Route IDs are UUIDs. Cookies are same-origin; the auth adapter owns creation, origin checks, expiry and secure cookie flags. A report uses the flattened `ReportSchema`. Request-changes requires the current `reportHash`, like confirmation.

- `POST /demo/session` → `DemoSessionDTO` (default `user-name-to-full-name`; also `amount-unit`)
- `POST /session/connect` → `{ projectId }`
- `GET /projects/:projectId/context` → `ContextDTO`
- `POST /agents/register` → `AgentDTO`
- `POST /tasks`, `PATCH /tasks/:taskId` → `TaskSnapshot`
- `GET /contracts/:contractId` → `ContractDTO`
- `POST /changes`, `PATCH /changes/:changeId` → `ChangeDTO`
- `GET /changes/:changeId` → `ChangeDetailDTO`
- `POST /changes/:changeId/analyze` → `AnalysisDTO`
- `POST /changes/:changeId/approve` → `ApprovalDTO` (candidate + recipients; active pointer unchanged)
- `POST /changes/:changeId/{reject,cancel,activate}` → `ChangeDTO`
- `GET /inbox?limit=…` → `InboxDTO` (pure read)
- `POST /recipients/:recipientId/{respond,report,confirm,request-changes}` → `RecipientDTO`
- `GET /events?afterCursor=…&limit=…` → `EventsDTO`
- `GET /health` → `{ status: "ok" }` (liveness, not database readiness)

The default fixture's five roles are synthetic, not team assignments. The expected default recipients are Frontend, Backend, Testing and Export. Auth has `no_evidence`; Export has `unknown`. Runtime sessions must allocate their own UUIDs. Unit tests: `npm test`; type check: `npm run typecheck`; production build: `npm run build`.

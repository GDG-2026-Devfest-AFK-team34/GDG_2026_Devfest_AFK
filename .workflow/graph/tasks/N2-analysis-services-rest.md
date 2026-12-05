# N2: Hybrid Intent/Contract Analysis + Shared Services + REST `/api/v1/*` (CG-05~08, CG-10)

## Goal
Implement the complete **shared domain services** (`src/server/services/`), **hybrid impact + intent analysis pipeline** (`src/server/analysis/`), and **all `/api/v1/*` REST routes** matching `origin/feat/frontend/http-client.ts` and `docs/sdd/04_API_MCP_AND_UI_SPEC.md` 100%.

## Owned Paths ONLY
- `src/server/analysis/**`, `src/server/services/**`, `src/app/api/v1/**` (and minor additions to `src/domain/**` / `src/server/repositories/**` if needed without breaking exports)

## Deliverables
1. **`src/server/analysis/`**:
   - `diff.ts`:
     - Validates `ContractDocument` (max depth 5, reject `$ref` / external URLs / `oneOf`/`anyOf`/`allOf` with `422 UNSUPPORTED_CONTRACT`) AND `RequirementDocument` (`kind: "requirement"`).
     - Enforces input limits (`<= 12` tasks, `<= 4` snippets/task, `<= 4000` chars/snippet, `<= 30000` total chars → `413 INPUT_TOO_LARGE`).
     - Computes deterministic `DiffRow[]` (`path`, `before`, `after`, `kind: "added"|"removed"|"changed"`) for both `API_CONTRACT` (JSON pointer paths like `/responseSchema/properties/name`, `/responseSchema/required/1`, `/description`) and `REQUIREMENT` (statement/terms Intent Diff).
   - `verifier.ts`:
     - Verifies AI/rule findings: exact 1-to-1 coverage of `analyzedTaskIds` (no missing/duplicate/unknown taskIds → `502 AI_OUTPUT_INVALID`), verifies every `EvidenceCitation` (`sourceId` exists in task, `lineStart..lineEnd` 1-based inclusive, `quote` matches snippet text, server recomputes `sourceHash`), enforces `unknown` when task has `!referencesDeclared && snippets.length === 0`, never lets AI downgrade deterministic `affected` findings.
   - `pipeline.ts`:
     - Runs deterministic rule analysis + optional Gemini Structured Output (`GEMINI_API_KEY`, native `fetch`, `AI_REQUEST_TIMEOUT_MS` default 15000ms, max 1 retry).
     - **Honest AI transparency (`INV-06`)**: If `GEMINI_API_KEY` is configured and Gemini fails/times out or fails citation verification, marks `analysis.state = "failed"` with `error: { code, message }` (NEVER hiding failure as AI success). When `GEMINI_API_KEY` is absent in local/demo runtime, runs deterministic rule+semantic engine labeled clearly `engine: "hybrid-rule-v1"` (NOT claiming Gemini ran!).
     - Also exports `evaluateHandshakeAlignment(change, handshake)` returning `AlignmentCheck` (`ALIGNED | POSSIBLE_MISUNDERSTANDING | INSUFFICIENT_EVIDENCE`).
2. **`src/server/services/`** (Single Service Layer for BOTH REST & MCP, `INV-01`):
   - `project-service.ts`: `createDemoSession`, `connectOwnerSession`, `getProjectContext`, `updateApprovalPolicy` (`manual | auto`), `registerAgent`, `upsertTask`, `getContract`, `getEvents(afterCursor, limit)`.
   - `change-service.ts`: `proposeChange`, `updateProposal` (`proposalRevision++`, marks prior analyses `stale`), `getChangeDetail`, `analyzeChange` (AI outside project lock, checks revision before saving), `approveChange` (validates `expectedRevision`, `analysisId`, `proposalRevision`, `contextRevision`, single-approved-per-contract `409 APPROVED_CHANGE_EXISTS`, full `recipientPlan`/`excludedFindings` validation, atomic candidate version + `change_recipients(pending)` with `activeVersionId` UNCHANGED; supports `idempotencyKey`; if project `approvalPolicy === "auto"` records `decidedBy: "auto_policy"`), `rejectChange`, `cancelChange`, `getActivationReadiness` (`{ ready, blockers }`), `activateChange` (all 5 checks: `approved`, all required recipients `confirmed` with matching `report_hash`, no `blocked`, `baseVersionId == activeVersionId`, `approvedContextRevision == project.contextRevision`).
   - `recipient-service.ts`: `getInbox` (**pure read**, ZERO status mutation or audit events!), `acknowledgeIntent` (explicit version-specific `ContextAck` → computes Drift `SYNCED | STALE | UNKNOWN`), `submitHandshake` (`ACCEPTED | NEEDS_CLARIFICATION | OBJECTED` + `AlignmentCheck`), `resolveHandshake` (owner note), `respondToChange` (`acknowledge | start | block | resume`, parent must be `approved`), `reportCompletion` (`reported` + server `reportHash`, invalidates prior `confirmed`; if `approvalPolicy === "auto"` and resolution `"adapted"` with non-empty summary, optionally auto-confirms with `confirmedBy: "auto_policy"` and checks auto-activation while logging explicit `auto_policy` audit events!), `confirmReport` (owner + `reportHash` match), `requestChanges` (owner + `reviewNote` → `in_progress`).
3. **All `/api/v1/**` REST Routes** (thin adapters returning `{ data, meta: { requestId } }` or `{ error: { code, message, retryable, details }, meta }` + `Cache-Control: no-store`):
   - `GET /api/v1/health`
   - `POST /api/v1/demo/session`, `POST /api/v1/session/connect`
   - `GET /api/v1/projects/[projectId]/context`, `PATCH /api/v1/projects/[projectId]/settings`
   - `POST /api/v1/agents/register`, `POST /api/v1/tasks`, `PATCH /api/v1/tasks/[taskId]`, `GET /api/v1/contracts/[contractId]`
   - `POST /api/v1/changes`, `GET /api/v1/changes/[changeId]`, `PATCH /api/v1/changes/[changeId]`
   - `POST /api/v1/changes/[changeId]/analyze`, `POST /api/v1/changes/[changeId]/approve`, `POST /api/v1/changes/[changeId]/reject`, `POST /api/v1/changes/[changeId]/cancel`, `GET /api/v1/changes/[changeId]/activation-readiness`, `POST /api/v1/changes/[changeId]/activate`
   - `GET /api/v1/inbox`, `GET /api/v1/events`
   - `POST /api/v1/recipients/[recipientId]/respond`, `POST /api/v1/recipients/[recipientId]/report`, `POST /api/v1/recipients/[recipientId]/confirm`, `POST /api/v1/recipients/[recipientId]/request-changes`, `POST /api/v1/recipients/[recipientId]/handshake`, `POST /api/v1/recipients/[recipientId]/handshake/resolve`
   - Plus `POST /api/v1/dev/bootstrap` (only when `DEMO_ENABLED !== "false"`): creates an isolated team pilot project and returns `{ projectId, ownerToken, agentTokens }` so 2-client MCP smoke tests work cleanly without manual DB seeding!

## Done Criteria
- `npm run typecheck && npm run build` pass with 0 errors
- Keep response shapes 100% aligned with `origin/feat/frontend/http-client.ts` (`POST /changes/:id/analyze`, `approve`, `reject`, `activate` return `ChangeDetail`!)
- Concise `<= 25` line handoff written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/engine.md`

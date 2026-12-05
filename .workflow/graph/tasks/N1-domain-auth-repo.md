# N1: Canonical Domain Types + AuthContext + Project-Scoped Repository + SQL Migration (CG-01/02/03)

## Goal
Build the rock-solid foundation for **CommonGround Backend & MCP** that is **100% type-compatible with `origin/feat/frontend`** (`src/features/commonground/types.ts` + `types-handshake.ts`) AND `docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md`.

## Owned Paths ONLY
- `src/domain/**`, `src/server/auth/**`, `src/server/repositories/**`, `supabase/migrations/**`
- DO NOT modify `src/components/**`, `src/features/**`, `src/app/page.tsx`, or remove existing exports in `src/types/commonground.ts`.

## Deliverables
1. **`src/domain/types.ts` & `src/domain/index.ts`**:
   - Define exact canonical types matching `origin/feat/frontend` (`git show origin/feat/frontend:src/features/commonground/types.ts` & `types-handshake.ts` for reference!) + `docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md`:
     - `ApprovalPolicy = "manual" | "auto"`, `DecidedBy = "human" | "auto_policy"`
     - `ChangeStatus`, `AnalysisState`, `RecipientStatus`, `ImpactVerdict`, `ReportResolution`, `RespondAction`
     - `IntentType = "API_CONTRACT" | "REQUIREMENT"`, `ContractDocument`, `RequirementDocument`, `IntentBody`
     - `SourceSnippet`, `ContractReference`, `TaskSnapshot`, `EvidenceCitation`, `ImpactFinding`, `DiffRow`, `AnalysisCoverage`, `AnalysisDTO`
     - `ContractVersion`, `ContractView`, `AgentView`, `RecipientReport`, `RecipientDTO`, `ChangeDTO`, `EventDTO`, `ProjectSnapshot`, `ChangeDetail`, `RecipientPlanItem`, `ExcludedFinding`, `ActivationReadiness`
     - `ActivitySource`, `ContextAck`, `DriftState` (`"SYNCED" | "STALE" | "UNKNOWN"`), `HandshakeStatus` (`"ACCEPTED" | "NEEDS_CLARIFICATION" | "OBJECTED"`), `AlignmentVerdict`, `AlignmentCheck`, `HandshakeDTO`
     - `AuthContext = { projectId: string; actorId: string; actorKind: "owner" | "agent"; role: "owner" | "agent"; agentId: string | null; demo: boolean }`
   - Add `src/domain/canonical.ts`: deterministic key-sorted canonical JSON serializer + UTF-8 SHA-256 hash (`canonicalHash`), LF line normalizer, `DomainError(httpStatus, code, message, retryable, details)`.
2. **`src/server/auth/context.ts`**:
   - HMAC-SHA256 token hashing (`TOKEN_HASH_SECRET` env with dev fallback warning, NEVER logging raw tokens).
   - HttpOnly cookie helper (`cg_session`, `SameSite=Lax`, `HttpOnly`, `Path=/`) for isolated demo/owner browser sessions.
   - `resolveRestAuth(request)` (checks `Authorization: Bearer <token>` first, then `cg_session` cookie) and `resolveAgentBearerAuth(request)` (Bearer only for MCP).
   - `requireOwner(ctx)`, `requireAgent(ctx)`, `assertSameProject(ctx, resourceProjectId)` (throws `404 NOT_FOUND` on cross-project access to hide existence, `INV-09`).
3. **`src/server/repositories/store.ts` & `src/server/repositories/seed-fixtures.ts`**:
   - Project-scoped persistence store backed by atomic JSON files in `process.env.CG_DATA_DIR || "/tmp/commonground-v1-store"` (persists across requests & serverless workers on same host, cleanly isolated per `projectId`, NO shared mutable demo state across visitors!).
   - Per-project async mutex lock `withProjectLock(projectId, fn)` guaranteeing atomic read-modify-write for approvals, activations, `event_seq`, and `mutation_keys` idempotency (`projectId + actorId + operation + key` with `request_hash` check → `409 IDEMPOTENCY_MISMATCH`).
   - Seed 3 scenarios for `POST /api/v1/demo/session`:
     - `user-name` (default, Fixture A): `user.read` (`name` → `fullName`), 5 roles (`Frontend`, `Backend`, `Testing` = affected; `Auth` = `no_evidence`; `Export` = `unknown` with no refs/snippets!) + agent Bearer tokens returned in bootstrap helper for MCP testing!
     - `amount-unit` (Fixture B): `order.summary` `amount` (`number`, description `"amount는 원 단위"` → `"amount는 천 원 단위"` + `const display = body.amount + "원";`).
     - `post-delete` (Fixture C, 15:01 Update): `REQUIREMENT` intent `"All authenticated users can delete posts."` → `"Only the author and administrators can delete posts."` with Frontend/Backend/Testing/Analytics tasks!
   - Also export `bootstrapTeamProject()` creating a real non-demo project with 1 owner token + 2+ agent tokens (Frontend, Backend, Testing) for live 2-client MCP verification!
4. **`supabase/migrations/001_commonground.sql`**:
   - Complete 11-table PostgreSQL schema (`projects`, `agents`, `tasks`, `contracts`, `contract_versions`, `changes`, `analyses`, `change_recipients`, `credentials`, `mutation_keys`, `audit_events`) + 4 required unique indexes (`one_approved_change_per_contract`, `one_recipient_per_agent`, `idempotency_scope`, `ordered_project_events`) + RLS enabled (deny direct `anon`/`authenticated`).

## Done Criteria
- `npm run typecheck && npm run build` pass with 0 errors
- Concise `<= 25` line handoff written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/engine.md`

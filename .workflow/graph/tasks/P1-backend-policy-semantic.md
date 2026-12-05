---
difficulty: hard
provider: claude
---

# P1: Close Backend Gaps — versionId ContextAck, AI Semantic Alignment, Transactional Auto Policy & Bilingual Requirement Scoring

## Context
Read `src/domain/types.ts`, `src/server/analysis/pipeline.ts`, `src/server/services/recipient-service.ts`, `src/server/services/change-service.ts`, `src/server/repositories/seed-fixtures.ts`, and `src/app/api/v1/recipients/[recipientId]/respond/route.ts`.
Stay strictly within `engine` owned paths (`src/domain/`, `src/server/`, `src/app/api/`, `supabase/`). Do NOT edit `src/features/commonground/**` or `src/components/**`.

## Requirements (from Team 34 Frontend Handoff §4 GPT/Gemini Review + Lead Product Direction Update)
1. **Key `ContextAck` by `versionId`**:
   - Add optional `acknowledgedVersionId?: string | null` to `ContextAck` in `src/domain/types.ts` (keep `acknowledgedVersion: number` intact for Frontend compatibility).
   - Update `supabase/migrations/001_commonground.sql` (`context_acknowledgements`) to include `acknowledged_version_id text` and include it in uniqueness/indexing.
   - Populate `acknowledgedVersionId` in `src/server/repositories/seed-fixtures.ts` initial acks (e.g. `"intent-post-delete-v1"`).
   - In `acknowledgeIntent()` and `respondToChange()` (`src/server/services/recipient-service.ts`):
     - Accept optional `targetVersion?: number` and `targetVersionId?: string | null` on `respondToChange` (when `action === "acknowledge"`).
     - Resolve the exact `ContractVersion.id` (from `change.proposedVersionId`, matching `contract.versions`, or `contract.activeVersionId`), and store/upsert `ContextAck` keyed by `(agentId, intentId, acknowledgedVersionId ?? acknowledgedVersion)` so an invalidated candidate version ack NEVER overwrites another candidate/active version ack.
     - Expose `targetVersion` and `targetVersionId` in `POST /api/v1/recipients/:id/respond` (`src/app/api/v1/recipients/[recipientId]/respond/route.ts`).
2. **AI Semantic Handshake Alignment (`evaluateHandshakeAlignmentAsync`)**:
   - Upgrade handshake alignment in `src/server/analysis/pipeline.ts`:
     - Export `evaluateHandshakeAlignmentAsync(change, handshake, options)` that calls Gemini Structured Output (`GEMINI_API_KEY` when set, timeout via `AI_REQUEST_TIMEOUT_MS`, max 1 retry) to judge semantic alignment (`ALIGNED | POSSIBLE_MISUNDERSTANDING | INSUFFICIENT_EVIDENCE`, `reasons[]`, `missingPoints[]`, `engine: "gemini-2.5-flash"`).
     - Keep `evaluateHandshakeAlignment` as an upgraded synchronous bilingual semantic-rule fallback (recognizing Korean/English concept equivalents like `작성자`/`author`, `관리자`/`admin`/`administrator`, `삭제`/`delete`/`remove`, `원`/`천 원`, `name`/`fullName`, checking ONLY `understoodIntent`—never letting `plannedChanges` mask omissions in `understoodIntent`, and labeling `engine: "semantic-rule-v1 (rule-fallback)"`).
     - Wire `submitHandshake` in `src/server/services/recipient-service.ts` to use `evaluateHandshakeAlignmentAsync` (falling back honestly if Gemini key is absent; if Gemini IS configured and fails/times out, record honest `INSUFFICIENT_EVIDENCE` with error reason—never fabricate `ALIGNED`!).
3. **Strict Transactional `auto` Policy (`maybeAutoConfirmAndActivate`)**:
   - Inside `maybeAutoConfirmAndActivate` (`src/server/services/recipient-service.ts`), running inside the single atomic `mutateProject` write transaction:
     - Re-verify `state.project.approvalPolicy === "auto"`, `change.status === "approved"`, `recipient.status === "reported"`, `recipient.latestReport.resolution === "adapted"`, and `recipient.latestReport.summary.trim().length > 0`.
     - **Halt & Escalate to Human** (append `auto_policy_escalated` audit event and leave recipient in `reported` without confirming) if ANY of these hold:
       - `recipient.handshake` is missing, OR `recipient.handshake.responseStatus !== "ACCEPTED"` (`NEEDS_CLARIFICATION` / `OBJECTED`), OR `recipient.handshake.alignment?.verdict !== "ALIGNED"` (`POSSIBLE_MISUNDERSTANDING` / `INSUFFICIENT_EVIDENCE`), OR `handshakeRequiresHuman(recipient.handshake)`.
       - Note: when `GEMINI_API_KEY` is configured, require AI alignment (`!alignment.engine.includes("rule")`); when `GEMINI_API_KEY` is unset (local/demo mode), require `alignment.verdict === "ALIGNED"` AND record `alignmentEngine` transparently in `reviewNote` and audit event payload.
     - When eligible, confirm with `confirmedBy: "auto_policy"` and re-check `computeActivationReadinessFromState(state, change)` in the same transaction; if `ready === true`, call `applyActivationInState(state, change, "auto_policy", "auto_policy")`.
4. **Zero-Dependency Bilingual BM25 / Concept-Graph Relevance for `REQUIREMENT` Analysis**:
   - In `src/server/analysis/pipeline.ts`, enrich `REQUIREMENT` impact detection with a lightweight bilingual concept/token similarity helper (zero external runtime deps, zero `lms link` dependency) so natural-language policy changes accurately match Korean/English code snippets (`권한`↔`requireAuth`/`auth`/`role`, `삭제`↔`delete`/`remove`, `관리자`↔`admin`, `작성자`↔`author`/`owner`, `금액`↔`amount`/`price`) while strictly keeping `INV-07` (`unknown` for missing snippets) and `INV-08` (every `affected`/`possible` finding MUST cite verified `sourceId` + `lineStart..lineEnd` + `quote` + `sourceHash`, zero fake `%`).

## Verification
- Run `npm run typecheck && npm run lint && npm run build`.
- Ensure zero breaking changes to existing `/api/v1/*` contracts.
- Write compact handoff (`<= 25` lines) to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/engine.md`.

5. **Frontend Update 4 (`a4951bc`) Alignment — `IntentImportance (CORE | MINOR)` & `AnalysisDTO.decisionBrief`**:
   - Read `src/features/commonground/types.ts` (lines 20–165) to mirror exact types into `src/domain/types.ts`:
     - `export type IntentImportance = "CORE" | "MINOR";`
     - Add `importance?: IntentImportance;` on `ContractView` (default helper: `contract.importance ?? (contract.type === "REQUIREMENT" ? "CORE" : "MINOR")`). Set `importance: "CORE"` for `intent-post-delete` and `"MINOR"` for `contract-user-read` / `contract-order-read` in `src/server/repositories/seed-fixtures.ts`.
     - Add `PermissionPreview` and `DecisionBrief` interfaces and optional `decisionBrief?: DecisionBrief | null` on `AnalysisDTO`.
   - **Auto-Approve Rule for CORE vs MINOR** (`src/server/services/change-service.ts`):
     - Under `approvalPolicy === "auto"`, **NEVER auto-approve a `CORE` intent** (stop in `"analyzed"` state so the human reviews `DecisionBriefCard` and approves once!).
     - Under `approvalPolicy === "auto"`, auto-approve a `MINOR` intent when `autoPlan.length > 0` (`decidedBy: "auto_policy"`).
   - **Generate `decisionBrief` in `src/server/analysis/pipeline.ts`**:
     - Populate `decisionBrief` on succeeded `AnalysisDTO` with `headline`, `expectedOutcomes[]`, `risks[]`, optional `preview` (`kind: "permission_matrix"` when the change modifies role/permission rules such as `post.delete` `"작성자/관리자"` / `"author/administrator"`, showing before/after rows for `작성자`, `관리자`, `일반 로그인 사용자`, `비로그인 사용자`, otherwise `null`), and honest `engine` (`"gemini-2.5-flash"` or `"hybrid-rule-v1"`).

# AGENTS.md — CommonGround (Team 34 / 2026 DevFest AFK · SDD)

## 1. Identity & Judging Formula
- **Product**: CommonGround — *"Git synchronizes code. CommonGround synchronizes intent."*
- **Scoring**: `(A. Works via Playwright + B. User Scalability + C. Productivity Impact) × D. Topic Fit (1–10)`
- **Rubric**: `https://web-three-steel-62.vercel.app/rubric`
- **Deployment**: External public URL (Vercel) required — **NO `localhost`**, **NO login gate**.

## 2. SDD Invariants (MUST NEVER VIOLATE)
1. **Single Service Layer (`INV-01`)**: REST (`/api/v1`) and MCP (`/api/mcp`) call the same service functions; MCP never HTTP-calls its own REST routes.
2. **Approval ≠ Activation (`INV-03`)**: Approving a change creates an immutable candidate version + inbox rows while keeping `active_version_id` unchanged until activation gates pass.
3. **Reported ≠ Confirmed (`INV-04`)**: Agent `report_completion` is `reported`; `confirmed` requires owner verification of exact `report_hash` (invalidated if report changes).
4. **Read ≠ Acknowledge (`INV-05`)**: `GET /inbox` / `get_inbox` is pure read — never mutates status or creates audit events.
5. **No Fake Success or Calibrated-% Claims (`INV-06`, `INV-07`)**: Never hide AI failure behind fake success; never display uncalibrated LLM confidence `%` or claim "all agents safe" / "100% compatible". Distinguish `unknown` (missing evidence) from `no_evidence` (scoped).
6. **Evidence Verification (`INV-08`)**: AI findings must cover all `analyzedTaskIds` once each and verify every `sourceId`/`quote`/`lineStart..lineEnd`/`sourceHash` against source snippets.
7. **Server Auth Context (`INV-09`)**: Never trust client-supplied `projectId`/`agentId`/`role`; never expose owner-only actions (`approve`/`reject`/`cancel`/`confirm`/`request-changes`/`activate`) as agent MCP tools.
8. **Honest Reporting (`INV-12`)**: Distinguish file creation vs execution, simulation vs real MCP connection, and never fabricate unmeasured productivity numbers.

## 3. Multi-Agent Ownership & Model/Effort Routing
- **Worktrees (`pj-x99-pr9`)**: `main` (Orchestrator) · `agent/engine` (`src/{types,data,lib,app/api,domain,server}/`) · `agent/ui` (`src/{components,features,app/{page,layout,globals,demo}}`) · `agent/qa` (`tests/`, `docs/`, `fixtures/`).
- **Adaptive Sub-Agent Routing (`.workflow/scripts/select-model.py`)**: Assign model & effort by role and difficulty (`easy`→`haiku/low`, `medium`→`sonnet/medium`, `hard`→`opus/high`, `critical`→`opus/xhigh`, auto-escalating on retry).
- **Mandatory Pre-Done Gate**: Always run `npm run typecheck && npm run build` (and Playwright E2E for `qa`/integration). Never claim done without fresh command output.

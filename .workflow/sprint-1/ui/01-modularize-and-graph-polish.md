# Sprint 1 (UI): Modularize Workspace + Interactive SVG Dependency Graph + Playwright UX Polish

## Goal
1. **Slash context memory usage** by breaking the 877-line `src/components/CommonGroundWorkspace.tsx` monolith into small, focused components under `src/components/workspace/` (`<= 240` lines each).
2. **Maximize Playwright & Visual Judging Impression `(A + B + C) × D`** with a crisp, scannable, interactive UX.

## Deliverables (ONLY inside `src/components/`, `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`)
1. **Modular Architecture (`src/components/workspace/`)**:
   - `MetricsHeader.tsx`: Brand banner, tagline (*"Git synchronizes code. CommonGround synchronizes intent."*), live productivity ROI counters (detected breaking changes, coordination messages saved, estimated minutes saved), tab navigation, and Reset button (`data-testid="reset-workspace"`).
   - `ProposalComposer.tsx`: 1-click scenario preset cards (`data-testid="preset-0"`, `preset-1`, ...) + custom change proposal form (`title`, `category`, `author`, `rationale`, `beforeSpec`, `afterSpec`) that submits to `POST /api/analyze` (with graceful client fallback) and shows loading state + analysis mode badge (`data-testid="proposal-submit"`).
   - `ImpactGraphPanel.tsx`: **Interactive SVG Dependency Graph** connecting Source Agent → Intent/Contract Hub → All 5 Role Nodes, visually distinguishing **Impacted (amber/rose highlight + animated edge)** vs **Safe (emerald muted)** nodes. Clicking any node filters/highlights its impact card & rationale.
   - `AgentInboxPanel.tsx`: Role filter pills with unread counters, per-item actions: Accept & Simulate Fix (`data-testid="inbox-accept-<id>"`), Dispute with inline comment, Report Completion (`data-testid="inbox-complete-<id>"`).
   - `HumanDashboardPanel.tsx`: Clean executive approval card showing side-by-side Before/After spec diff, impacted vs safe summary, inbox verification readiness progress bar, and Final Approve (`data-testid="approve-proposal"`) / Request Changes (`data-testid="reject-proposal"`) buttons.
   - `SharedMemoryPanel.tsx`: Versioned decisions list, quick Add Decision form (persisted to `localStorage`), and 1-click Copy & Download for `AGENTS.md` (`data-testid="export-agents-md"`) and MCP 7-Tool JSON (`data-testid="export-mcp-json"`).
   - `ContractRegistryPanel.tsx`: API/Policy contracts with visual side-by-side Before/After schema diff and consumer role badges.
2. **Thin Shell (`src/components/CommonGroundWorkspace.tsx`)**:
   - Keep `< 220` lines managing state, `localStorage` persistence (`commonground-workspace-v1`), Reset, and `/api/analyze` integration.
   - Pass current `decisions` in the `/api/analyze` POST body so edits in Shared Memory flow into analysis.
3. **Stable `data-testid`s & Zero Console Errors**:
   - Tab buttons: `data-testid="tab-impact"`, `tab-inbox`, `tab-dashboard`, `tab-memory`, `tab-contracts`.
   - Ensure zero React hydration mismatches (no `Date.now()` / locale drift during SSR render), responsive on both `1440×900` desktop and `390×844` mobile.

## Done Criteria
- Every new file under `src/components/workspace/` is modular (`<= 240` lines)
- `npm run typecheck` passes with 0 errors
- `npm run build` succeeds
- Handoff summary (`<=35` lines) written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/ui.md`

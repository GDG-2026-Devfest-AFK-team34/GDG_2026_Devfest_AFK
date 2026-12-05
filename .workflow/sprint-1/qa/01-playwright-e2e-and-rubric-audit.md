# Sprint 1 (QA): Headless Playwright E2E Smoke Suite + Judging Rubric Audit

## Goal
Build the automated Playwright verification harness that mimics the hackathon AI Judge (Entrepreneur · Engineer · Investor personas visiting the deployed URL via Playwright) and audit the current app against `(A + B + C) × D`.

## Deliverables (ONLY inside `tests/` and `docs/`)
1. **Playwright E2E Smoke Script (`tests/e2e-smoke.mjs`)**:
   - Load pre-installed Playwright cleanly in ESM:
     `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");`
     (executed with `NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules`).
   - Read `BASE_URL` from `process.env.BASE_URL || "http://127.0.0.1:3099"`.
   - Verify end-to-end without brittle selectors (support both `data-testid` and accessible Korean/English text fallback):
     1. Initial page loads with HTTP 200, non-empty content, **0 console errors**, **0 uncaught page errors**, **0 failed `/api/` requests**.
     2. `POST /api/analyze` returns 200 with a valid `proposal` payload (`impacts` array non-empty).
     3. Clicking through all 5 core tabs (`Impact`, `Inbox`, `Dashboard`, `Shared Memory`, `Contract Registry`) renders cleanly without errors.
     4. Triggering a different preset OR submitting a custom change proposal updates the Impact Analysis results dynamically.
     5. Executing E2E coordination workflow: Agent Inbox action → Human Dashboard Approve updates UI state.
     6. `localStorage` persistence check across `page.reload()`, followed by Reset check.
     7. Responsive check + screenshot capture at Desktop (`1440x900`) and Mobile (`390x844`) saved to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/artifacts/` (`desktop-impact.png`, `mobile-impact.png`), checking no extreme horizontal overflow (`scrollWidth <= innerWidth + 8`).
   - Print a clear pass/fail checklist summary and exit `0` on full pass, non-zero on failure.
2. **Judging Rubric Audit (`docs/QA_RUBRIC_REPORT.md`)**:
   - Audit the app as the 3 AI Judge personas (Entrepreneur, Engineer, Investor) on `A` (Works), `B` (User Scalability), `C` (Productivity Impact), `D` (Topic Fit).
   - Provide concrete, prioritized Sprint 2 improvements for `engine` and `ui` (keep concise, `<= 120` lines).

## Done Criteria
- `tests/e2e-smoke.mjs` runs cleanly against local production server (`PORT=3098`) and exits `0`
- Screenshots saved in `.workflow-runtime/artifacts/`
- `docs/QA_RUBRIC_REPORT.md` created
- Handoff summary (`<=35` lines) written to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/qa.md`

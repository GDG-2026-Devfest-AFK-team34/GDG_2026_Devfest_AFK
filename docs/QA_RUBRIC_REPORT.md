# QA Rubric Report — Sprint 1 (agent/qa, 2026-12-05)

Audited build: `agent/qa` @ `8db1148` (same `src/` as `main`), `npm run build` → `PORT=3098 npm run start`.
Harness: `tests/e2e-smoke.mjs` (headless Chromium, judge-like context, no clipboard permission).

## 1. E2E smoke result — 10 PASS + 1 XFAIL (BUG-1), exit 0 (`STRICT=1` → exit 1)

`6a` is listed in `KNOWN_BUGS` in `tests/lib/runner.mjs` because the fix lives in `src/` (not QA-owned).
It prints `XFAIL` while broken and `XPASS` once fixed; then delete the entry. Against a patched copy: 11/11.

| # | Check | Result |
|---|---|---|
| 1 | Initial load 200, non-empty, brand visible | PASS |
| 2 | `POST /api/analyze` → `proposal.impacts` (5, 2 breaking); `{}` → 400 | PASS |
| 3 | 5 tabs (Impact, Inbox, Dashboard, Shared Memory, Contracts) render | PASS |
| 4 | Preset click + custom proposal re-render Impact result | PASS |
| 5 | Inbox "수정 & 검증 완료 보고" → Dashboard "최종 승인" → Impact badge "최종 승인됨" | PASS |
| 6a | localStorage survives `page.reload()` | **FAIL** |
| 6b | Reset (초기화) restores seed state | PASS |
| 8 | AGENTS.md export: no error without clipboard permission; exported text is AGENTS.md | PASS |
| 7 | Desktop 1440×900 / Mobile 390×844: no horizontal overflow, screenshots | PASS |
| 0 | 0 console errors, 0 page errors, 0 failed `/api/` calls | PASS |

Run: `NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3098 node tests/e2e-smoke.mjs`

## 2. Bugs found in `src/` (owner: ui)

### BUG-1 (P0, rubric A) — persistence is broken; every reload wipes the workspace
- File: `src/components/CommonGroundWorkspace.tsx:94-126`
- Symptom: the save effect runs on first mount with seed state and overwrites `commonground-workspace-v1`
  before the deferred (`setTimeout 0`) load effect reads it. Any proposal, inbox action or approval is lost on reload.
- Fix (verified: patched copy outside the repo → suite 11/11, exit 0):
```diff
   const [isAnalyzing, setIsAnalyzing] = useState(false);
+  const [hydrated, setHydrated] = useState(false);
 ...
       } catch {
         // Ignore malformed localStorage
+      } finally {
+        setHydrated(true);
       }
 ...
   useEffect(() => {
+    if (!hydrated) return;
     try {
       localStorage.setItem(
 ...
-  }, [proposals, decisions]);
+  }, [proposals, decisions, hydrated]);
```

### GAP-2 (P1, A/C) — Human Dashboard shows no approval state
- `CommonGroundWorkspace.tsx:727-782`: after "최종 승인" the card looks identical; status appears only on the Impact tab.
  A judge clicking Approve sees no feedback. Add a status badge + disable the pressed button.

### GAP-3 (P1, A) — clipboard failure is silent
- `copyAgentsMarkdown` (`:280`) has no try/catch. Chromium accepted it in this run, but in a non-secure
  context or with permission denied it rejects and logs an unhandled error. Wrap in try/catch and fall back to a
  `Blob` download or a `<textarea>` modal.

### GAP-4 (P2, B) — mobile hides 3 of 5 tabs
- At 390px only Impact + Inbox are visible; the rest need horizontal scrolling with no hint. Use a 2-row grid or short labels on `sm:`.

### GAP-5 (P2, testability) — no `data-testid` / ARIA tab semantics
- Tabs are plain `<button>`s; labels are not linked to inputs (`<label>` without `htmlFor`).
  Suite already supports these ids, so adding them only makes it sturdier:
  `tab-{impact|inbox|dashboard|memory|contracts}`, `preset-{preset.id}`, `proposal-title-input`,
  `proposal-after-spec`, `run-analysis`, `impact-result`, `inbox-complete`, `approve-proposal`,
  `reset-workspace`, `export-agents-md`. Prefer `role="tablist"`/`role="tab"` + `aria-selected`.

## 3. Persona audit

| Persona | A Works | B Scalability | C Productivity | D Topic fit |
|---|---|---|---|---|
| Entrepreneur | 7 — flows click through; reload loses work | 6 — solo preset exists, but UI speaks "AI agents" only | 7 — KPI strip visible on load | 8 |
| Engineer | 6 — no Gemini path yet, analysisMode always `hybrid-local`; persistence bug | 6 — fixed 5 seeded agents, cannot add own agent/contract | 6 — impacts are keyword-heavy (`역할 키워드("name")`) | 8 |
| Investor | 7 | 5 — no team/workspace concept, no import of real repo/spec | 6 — "절감 메시지/시간" formulas are opaque (×4, ×18 min) | 8 |

Estimated `(A+B+C)×D` ≈ (6.7 + 5.7 + 6.3) × 8 ≈ **150**. Largest swing: fix BUG-1 (A) and make B tangible.

### What judges will like
- Zero login, instant value: the first screen already shows a real breaking-change analysis and KPIs.
- Graceful API fallback in the client (`runImpactAnalysis` falls back to the local engine).
- No console noise, no overflow, `/api/analyze` validates input (400 with a Korean message).

## 4. Sprint 2 priorities — `(A+B+C)×D`

### ui
1. **[A] Fix BUG-1** (patch above) — P0, 4 lines.
2. **[A/C] Approval feedback on Dashboard** (GAP-2) + confetti-free "approved → metrics" bump.
3. **[C] Explain the KPI math**: tooltip "4 messages per breaking consumer, 18 min per sync" and a
   before/after timeline ("without CommonGround: 6 Slack pings, 54 min").
4. **[B] Solo/PM mode toggle**: relabel agents as "me / Claude / Cursor" and show a 1-person preset path first.
5. **[A] Dependency graph** for the active proposal (author → contract → impacted agents), per PRD Slice 2.
6. **[testability]** add the `data-testid`s and tab ARIA from GAP-5; clipboard try/catch (GAP-3); mobile tabs (GAP-4).

### engine
1. **[A/D] Gemini structured output path** behind `GEMINI_API_KEY`, `analysisMode: "gemini-hybrid"`,
   timeout ≤ 8 s, always fall back to `hybrid-local`. Expose mode in the UI so judges see "AI reasoning".
2. **[C] Reduce keyword noise**: matchedSignals currently list `역할 키워드("name")` twice; dedupe and rank
   contract-field matches above keyword matches; cap at 4 chips.
3. **[B] Accept user-defined agents/contracts** in `/api/analyze` body (fall back to seed when absent) so
   custom teams work, not only the five seeded agents.
4. **[C] Return quantified impact** from the engine (`estimatedMinutesSaved`, `messagesAvoided`) instead of
   UI-side magic numbers, so the numbers stay consistent in API and UI.
5. **[D] MCP export**: `GET /api/mcp-manifest` (7 tools from PRD §2) and AGENTS.md export via API, to show
   integration with real coding agents.

### qa (next sprint)
- Re-run suite after ui/engine merge; add Gemini-mode assertion when key present; add Shared Memory add-decision check.

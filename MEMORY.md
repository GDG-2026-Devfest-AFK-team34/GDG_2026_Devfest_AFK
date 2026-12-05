# MEMORY.md — CommonGround Live Engineering State (Team 34)

Updated: **2026-12-05 15:02 KST**

## Current Sprint Status (`pj-x99-pr9`)
- **Workflow**: 4-Pane Herdr (`AFK Multi-Agent`) + 3 Git Worktrees (`agent/engine`, `agent/ui`, `agent/qa`) + adaptive model/effort routing (`select-model.py`).
- **SDD Docs Synced**: `CLAUDE.md`, `AGENTS.md`, `MEMORY.md`, `REQUIREMENTS.md`, `ARCHITECTURE.md`, `DESIGN.md`, and `docs/sdd/00_SDD_INDEX.md` ~ `06_VERIFICATION_AND_EVAL_SPEC.md`.
- **Sprint 1 QA Findings (`.workflow-runtime/handoffs/qa.md`)**:
  - `tests/e2e-smoke.mjs` vs prod build: **10 PASS + 1 XFAIL**, 0 console/page errors, 0 failed `/api/` calls.
  - **P0 `BUG-1`**: `CommonGroundWorkspace.tsx` mount save `useEffect` overwrote `localStorage` before async load → requires `hydrated` guard (verified 11/11 when patched).
  - **UI Gaps**: 390px mobile hides 3/5 tabs; Dashboard lacks explicit post-approval feedback badge; clipboard copy needs download fallback.
  - **Workflow Fix**: Use `setsid` + `kill -- -PGID` for temporary `next start` verification servers to prevent lingering port `:3098`/`:3099`.

## Priority SDD Convergence Gaps (Sprint 2 Targets)
1. `/demo` 3-step judging path (`예시 프로젝트로 체험` → `변경 영향 분석` → `검토한 대상에게 변경 요청 등록`) with exact Korean labels & `390px` mobile completion.
2. Strict 4-level `ImpactVerdict` (`affected | possible | no_evidence | unknown` with Export=`unknown`, Auth=`no_evidence`), removing uncalibrated `%` confidence displays.
3. Source quote/line/hash verification + honest AI failure reporting ("구조 검사만 완료 · AI 분석 실패").
4. Separate `approved` vs `activated` and `reported` vs `confirmed(report_hash)`.
5. Fix `BUG-1` (`hydrated` guard) + Supabase DB / official `mcp-handler` upgrade as env credentials allow.

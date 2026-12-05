# CLAUDE.md — CommonGround (Team 34 · SDD Context Contract)

@AGENTS.md
@MEMORY.md

## SDD Reference Map (Read ONLY what your role needs)
| File | Scope |
| --- | --- |
| `AGENTS.md` | Engineering guardrails, SDD invariants, role ownership, verification |
| `MEMORY.md` | Live sprint status, QA findings, active gaps, next priorities |
| `REQUIREMENTS.md` | P0 requirements, Fixture A/B, DoD, Non-Goals, <3h scope reduction |
| `ARCHITECTURE.md` | Single-service REST=MCP, domain types, 11-table DB, state machines, AI pipeline |
| `DESIGN.md` | `/demo` 3-step judging path, tokens, 10 components, exact Korean labels, 390px a11y |
| `docs/sdd/00_SDD_INDEX.md` ~ `06_VERIFICATION_AND_EVAL_SPEC.md` | Full traceable SDD suite (`INV-*`, `REQ-*`, `CG-01~12`, `U01–U08`, `I01–I15`) |

## Strict Context Hygiene
1. Do NOT scan unrelated directories, `node_modules/`, `.next/`, `package-lock.json`, or `.workflow-runtime/`.
2. Read ONLY your role prompt (`.workflow/roles/<role>.md`), active task brief, owned files, and compact peer handoffs (`<=35` lines).
3. Keep components modular (`<=240` lines). Run `npm run typecheck && npm run build` before reporting done.

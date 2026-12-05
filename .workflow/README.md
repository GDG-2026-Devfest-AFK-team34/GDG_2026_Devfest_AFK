# CommonGround Multi-Agent Workflow (`pj-x99-pr9`)

## Topology (4 Herdr Panes + 3 Git Worktrees)
| Pane | Role | Worktree / Branch | Owned Paths |
| --- | --- | --- | --- |
| Left | Orchestrator | `/home/pj/dev/GDG_2026_Devfest_AFK` (`main`) | Merge, Integration Gate, Auto `git push` |
| Right Top | `engine` | `../GDG_2026_Devfest_AFK-wt-engine` (`agent/engine`) | `src/types/`, `src/data/`, `src/lib/`, `src/app/api/` |
| Right Mid | `ui` | `../GDG_2026_Devfest_AFK-wt-ui` (`agent/ui`) | `src/components/`, `src/app/{page,layout,globals}.*` |
| Right Bot | `qa` | `../GDG_2026_Devfest_AFK-wt-qa` (`agent/qa`) | `tests/`, `docs/` |

## Context Memory Hygiene
- `.claudeignore` excludes `node_modules/`, `.next/`, `package-lock.json`, `.workflow-runtime/`.
- Every `claude -p` call runs with `--no-session-persistence`, `--disable-slash-commands`, `--no-chrome`, and a compact `<40`-line role system prompt.
- Cross-agent communication happens ONLY through compact `<35`-line handoffs in `.workflow-runtime/handoffs/<role>.md`.

## Queue a New Task
```bash
.workflow/scripts/enqueue.sh engine 02-vector-scoring "Add cosine similarity scoring..."
```

## Role × Difficulty Model & Effort Routing (`select-model.py`)
Every queued task automatically selects `--model` and `--effort` by role + difficulty (or explicit YAML frontmatter `difficulty` / `model` / `effort`), and escalates on Ralph retries:
- `easy` (scout, docs, copy tweaks) → `haiku` / `low`
- `medium` (default `ui`, `qa`, standard CRUD/tests) → `sonnet` / `medium` (escalates `sonnet/high` → `opus/high`)
- `hard` (default `engine`, core architecture, complex graph/AI) → `opus` / `high` (escalates → `opus/xhigh`)
- `critical` (hard conflict / repeated failure) → `opus` / `xhigh`

```bash
.workflow/scripts/enqueue.sh ui 02-tooltip-copy "Polish Korean badge labels" easy
.workflow/scripts/enqueue.sh engine 02-gemini-schema "Add structured output retry" hard
```

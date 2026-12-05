# N0: Team 34 GitHub Coordination Issue & Teammate Branch Audit

## Goal
Establish transparent, structured GitHub team communication for **MCP & Backend** (`박재현 / PJH720`) aligned with Frontend (`@k01099045350-hash`, `origin/feat/frontend`), AI/PM (`@yongheui1984`), and Lead (`최서빈`).

## Actions (via `gh` & `git` read-only commands)
1. Run `git fetch --all --prune` and check existing branches/PRs/issues on `GDG-2026-Devfest-AFK-team34/GDG_2026_Devfest_AFK`.
2. Check if a coordination issue titled `[Team 34] Backend & MCP API Contract · 통합 현황판` already exists (`gh issue list --state open`).
   - If NOT, create it with `gh issue create` in crisp Korean covering:
     - Our role: **MCP & Backend (`PJH720`)**
     - Confirmed alignment with `origin/feat/frontend` (`40e2cc4` `http-client.ts`, `types.ts`, `types-handshake.ts`, `HANDOFF.md`) AND 15:01 Product Direction Update (Intent Diff `API_CONTRACT`/`REQUIREMENT`, Context Drift `SYNCED/STALE/UNKNOWN`, Semantic Handshake `ACCEPTED/NEEDS_CLARIFICATION/OBJECTED`, Approval Policy `manual`/`auto`).
     - Exact list of `/api/v1/*` endpoints + `/api/mcp` 12 agent tools currently being implemented via our DAG pipeline (`N1`→`N2`→`N3`→`N4`).
     - Explicit note that we do NOT modify Frontend's `src/features/commonground/` or `src/components/cg/` files so merging `feat/frontend` + Backend/MCP will be conflict-free.
     - Tag `@k01099045350-hash` and `@yongheui1984` politely asking for any additional fields/env needs.
   - If it already exists, post a concise progress comment instead of duplicating.
3. Write the issue URL and branch inventory into `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/github.md` (`<= 25` lines).

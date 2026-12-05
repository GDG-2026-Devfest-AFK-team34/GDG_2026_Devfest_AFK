# CLAUDE.md — CommonGround Multi-Agent Context Contract (Team 34)

Project: **CommonGround** — *"Git synchronizes code. CommonGround synchronizes intent."*
Hackathon Goal: `(A. Works via Playwright + B. User Scalability + C. Productivity Impact) × D. Topic Fit`.
Zero login wall, zero external DB required, Vercel production-ready.

## Strict Context Hygiene (READ ONLY WHAT YOU OWN)
1. **Do NOT scan the whole repository** or read `package-lock.json`, `.next/`, `node_modules/`, or other roles' directories.
2. Read ONLY:
   - Your assigned role prompt (`.workflow/roles/<role>.md`)
   - Your current task brief
   - Files strictly inside your owned paths
   - Compact peer handoffs in `.workflow-runtime/handoffs/` (max 40 lines each)
3. Keep all code modular (`<= 220` lines per component/file when decomposing) so future `claude -p` passes stay low-context and fast.
4. Always run your verification gate (`npm run typecheck && npm run build` for `engine`/`ui`) before reporting done.
5. Write a concise `<= 35` line handoff to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/<role>.md` with: changed files, key exports/interfaces, verification result, and any follow-up notes.

# Folder Contract: `src/server/services/` (Owner: `engine` / Lead)
- Shared domain service layer called identically by REST (`/api/v1`) and MCP (`/api/mcp`) (`INV-01`).
- Enforce invariants: `approved` ≠ `activated` (`INV-03`), `reported` ≠ `confirmed(report_hash)` (`INV-04`), `get_inbox` read ≠ `acknowledged` (`INV-05`).
- Lock order: `projects → mutation_keys → contracts → changes → change_recipients/tasks` (`INV-10`). Run AI calls outside DB transactions.

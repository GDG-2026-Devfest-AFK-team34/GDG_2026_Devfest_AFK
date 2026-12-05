# Folder Contract: `src/server/repositories/` (Owner: `engine` / Lead)
- Project-scoped persistence layer (`Supabase PostgreSQL` primary; adapter interface for isolated demo fallback).
- Every query MUST filter by authenticated `ctx.projectId`. Never store shared state in module globals (`INV-02`).

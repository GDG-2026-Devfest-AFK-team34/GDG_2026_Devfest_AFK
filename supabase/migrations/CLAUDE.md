# Folder Contract: `supabase/migrations/` (Owner: `engine` / Lead)
- 11-table schema (8 domain + 3 ops) with mandatory unique indexes (`one_approved_change_per_contract`, `one_recipient_per_agent`, `idempotency_scope`, `ordered_project_events`) and RLS enabled (`anon`/`authenticated` direct access denied).
- Reference: `docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md` §3.

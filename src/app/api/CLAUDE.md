# Folder Contract: `src/app/api/` (Owner: `engine`)
- Thin HTTP adapters only: `Zod validate → AuthContext → Service call → Envelope DTO`.
- Return `{ data, meta: { requestId } }` or `{ error: { code, message, retryable, details }, meta }` with `Cache-Control: no-store`.
- Reference: `docs/sdd/04_API_MCP_AND_UI_SPEC.md` §1–2.

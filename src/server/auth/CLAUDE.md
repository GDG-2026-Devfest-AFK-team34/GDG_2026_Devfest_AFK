# Folder Contract: `src/server/auth/` (Owner: `engine` / MCP)
- Resolves `AuthContext` strictly from server-verified HttpOnly session cookies or Bearer token SHA-256 hashes (HMAC with `TOKEN_HASH_SECRET`).
- NEVER trust `projectId`, `agentId`, or `role` from request bodies (`INV-09`).
- NEVER log raw tokens, cookies, or secrets. Cross-project access returns consistent `404 NOT_FOUND`.

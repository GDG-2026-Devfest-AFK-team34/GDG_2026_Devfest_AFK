# Folder Contract: `src/server/analysis/` (Owner: `engine` / AI)
- Hybrid Impact Engine: deterministic `ContractDocument` diff (max depth 5, reject `$ref` with `422`, input `<= 30,000` chars else `413`) + Gemini Structured Output + server-side verification.
- Verify 100% `analyzedTaskIds` coverage (no duplicates/omissions/hallucinations) and exact `sourceId`/`quote`/`lineStart..lineEnd`/`sourceHash` match (`INV-08`).
- Missing evidence = `unknown` (never downgrade to `no_evidence`); never hide AI failures behind fake success (`INV-06`).

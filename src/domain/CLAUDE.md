# Folder Contract: `src/domain/` (Owner: `engine` / Lead)
- Single Source of Truth for `ContractDocument`, `AuthContext`, `ChangeStatus`, `AnalysisState`, `RecipientStatus`, `ImpactVerdict`, `ImpactFinding`, `EvidenceCitation`, and Zod schemas.
- Never duplicate status unions or enum strings in UI/REST/MCP layers.
- Never break backwards compatibility of exported types without updating callers.
- Reference: `ARCHITECTURE.md` §3, `docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md` §2.

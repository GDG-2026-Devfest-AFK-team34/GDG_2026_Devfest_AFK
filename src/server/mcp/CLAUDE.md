# Folder Contract: `src/server/mcp/` (Owner: `engine` / MCP)
- Stateless MCP adapter (`mcp-handler` 2.x) exposing ONLY the 10 agent tools (`register_agent`, `get_context`, `register_task`, `propose_change`, `analyze_change`, `get_inbox`, `respond_to_change`, `report_completion`, `get_change`, `get_updates`).
- NEVER expose owner-only actions (`approve`, `reject`, `cancel`, `confirm`, `request-changes`, `activate`) as MCP tools (`INV-09`).
- Call `src/server/services/` directly — never HTTP-call own REST routes (`INV-01`).

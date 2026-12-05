# Folder Contract: `src/server/mcp/` (Owner: `engine` / MCP)
- Stateless MCP adapter exposing ONLY the 12 agent tools (`register_agent`, `get_context`, `register_task`, `propose_change`, `analyze_change`, `get_inbox`, `acknowledge_intent`, `submit_handshake`, `respond_to_change`, `report_completion`, `get_change`, `get_updates`).
- NEVER expose owner-only actions (`approve`, `reject`, `cancel`, `confirm`, `request-changes`, `resolve_handshake`, `activate`) as MCP tools (`INV-09`).
- Call `src/server/services/` directly — never HTTP-call own REST routes (`INV-01`).

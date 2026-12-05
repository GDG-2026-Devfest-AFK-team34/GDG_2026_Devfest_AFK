import { NextResponse, connection } from "next/server";
import { isGeminiConfigured, GEMINI_MODEL } from "@/lib/gemini";
import { executeTool } from "@/lib/mcp/executor";
import { getState } from "@/lib/mcp/store";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { isObj } from "@/lib/request-guards";

const SERVER_INFO = { name: "commonground-mcp", title: "CommonGround Intent Sync", version: "0.2.0" };
const PROTOCOL_VERSION = "2025-06-18";

function status() {
  const st = getState();
  const gemini = isGeminiConfigured();
  return {
    ok: true,
    analysisMode: gemini ? "gemini" : "hybrid-deterministic",
    geminiConfigured: gemini,
    geminiModel: gemini ? GEMINI_MODEL : null,
    agents: st.agents.length,
    tasks: st.tasks.length,
    proposals: st.proposals.length,
    openInboxItems: st.proposals.flatMap((p) => p.inboxItems).filter((i) => i.status !== "completed").length,
    instanceStartedAt: st.startedAt,
    storage: "in-memory (zero external DB; resets on cold start)",
  };
}

/** GET /api/mcp — tool catalogue + live server status. */
export async function GET() {
  await connection();
  return NextResponse.json({
    server: { ...SERVER_INFO, protocolVersion: PROTOCOL_VERSION },
    status: status(),
    tools: MCP_TOOLS,
    usage: {
      simple: 'POST /api/mcp { "tool": "get_inbox", "arguments": { "agentId": "agent-fe" } }',
      jsonRpc: 'POST /api/mcp { "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "get_context", "arguments": {} } }',
    },
  });
}

type RpcId = string | number | null;
const rpcResult = (id: RpcId, result: unknown) => NextResponse.json({ jsonrpc: "2.0", id, result });
const rpcError = (id: RpcId, code: number, message: string) =>
  NextResponse.json({ jsonrpc: "2.0", id, error: { code, message } });

async function handleJsonRpc(body: Record<string, unknown>) {
  const id: RpcId = typeof body.id === "string" || typeof body.id === "number" ? body.id : null;
  const params = isObj(body.params) ? body.params : {};
  switch (body.method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Call get_context before work, propose_change for contract/policy changes, then get_inbox → respond_to_change → report_completion.",
      });
    case "notifications/initialized":
      return new NextResponse(null, { status: 202 });
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: MCP_TOOLS });
    case "tools/call": {
      const outcome = await executeTool(params.name, params.arguments);
      const payload = outcome.ok ? outcome.result : { error: outcome.error, status: outcome.status };
      return rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
        isError: !outcome.ok,
      });
    }
    default:
      return rpcError(id, -32601, `Method not found: ${String(body.method)}`);
  }
}

/**
 * POST /api/mcp
 * - Simple: { tool, arguments? } → { ok, tool, result } (or { ok: false, error })
 * - JSON-RPC 2.0 MCP: initialize, tools/list, tools/call, ping
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON 본문을 해석할 수 없습니다." }, { status: 400 });
  }
  if (!isObj(body)) {
    return NextResponse.json({ ok: false, error: "요청 본문은 JSON 객체여야 합니다." }, { status: 400 });
  }
  if (body.jsonrpc === "2.0") return handleJsonRpc(body);

  const outcome = await executeTool(body.tool, body.arguments);
  if (!outcome.ok) {
    return NextResponse.json({ ok: false, tool: body.tool ?? null, error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json({ ok: true, tool: body.tool, result: outcome.result });
}

/**
 * Stateless Remote MCP Endpoint (`/api/mcp`, CG-09 / MCP-01 / INV-01 / INV-09).
 *
 * - `GET /api/mcp`: Public discovery metadata (agent tools of the active backend, Bearer scheme, Antigravity snippet).
 * - `POST /api/mcp`: JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `ping`,
 *   `tools/list`, `tools/call`).
 * - `tools/call` strictly enforces `Authorization: Bearer <AGENT_TOKEN>` and invokes the services
 *   directly (never HTTP-calls `/api/v1/*`, never exposes owner actions). With `DATABASE_URL`:
 *   `resolveDurableMcpContext` + `callDurableMcpTool` on the Postgres-backed services (11 tools).
 *   Without it: `resolveAgentBearerAuth` + `handleMcpToolCall` on the in-memory prototype (12 tools).
 */

import { randomUUID } from "node:crypto";
import { NextResponse, connection } from "next/server";
import { isDomainError } from "@/domain";
import { resolveAgentBearerAuth } from "@/server/auth";
import {
  handleMcpToolCall,
  MCP_AGENT_TOOLS,
  MCP_INSTRUCTIONS,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
} from "@/server/mcp";
import {
  callDurableMcpTool,
  durableMcpEnabled,
  DURABLE_MCP_INSTRUCTIONS,
  DURABLE_MCP_TOOLS,
  resolveDurableMcpContext,
  toMcpError,
} from "@/server/mcp/durable";

type RpcId = string | number | null;

function createRequestId(): string {
  return `mcp_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function baseHeaders(requestId: string, extra?: Record<string, string>): Headers {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Request-Id": requestId,
  });
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return headers;
}

function rpcResult(id: RpcId, result: unknown, requestId: string, status = 200): NextResponse {
  return NextResponse.json(
    { jsonrpc: "2.0", id, result },
    { status, headers: baseHeaders(requestId) },
  );
}

function rpcError(
  id: RpcId,
  code: number,
  message: string,
  requestId: string,
  options: { status?: number; data?: Record<string, unknown>; headers?: Record<string, string> } = {},
): NextResponse {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      error: {
        code,
        message,
        ...(options.data ? { data: options.data } : {}),
      },
    },
    {
      status: options.status ?? 200,
      headers: baseHeaders(requestId, options.headers),
    },
  );
}

function resolvePublicMcpUrl(request: Request): string {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const forwardedHost =
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host")?.trim();

  if (forwardedHost) {
    const proto =
      forwardedProto ||
      (forwardedHost.startsWith("localhost") || forwardedHost.startsWith("127.0.0.1")
        ? "http"
        : "https");
    return `${proto}://${forwardedHost}/api/mcp`;
  }

  try {
    const url = new URL(request.url);
    return `${url.origin}/api/mcp`;
  } catch {
    return "https://YOUR_DEPLOYMENT/api/mcp";
  }
}

/** GET /api/mcp — Public MCP discovery metadata (no secrets, no state mutation). */
export async function GET(request: Request) {
  await connection();
  const requestId = createRequestId();
  const serverUrl = resolvePublicMcpUrl(request);

  return NextResponse.json(
    {
      server: MCP_SERVER_INFO,
      protocolVersion: MCP_PROTOCOL_VERSION,
      backend: durableMcpEnabled() ? "durable-postgres" : "in-memory-prototype",
      toolCount: (durableMcpEnabled() ? DURABLE_MCP_TOOLS : MCP_AGENT_TOOLS).length,
      tools: durableMcpEnabled() ? DURABLE_MCP_TOOLS : MCP_AGENT_TOOLS,
      authScheme: "Bearer <AGENT_TOKEN>",
      ownerActionsExposed: false,
      antigravitySetup: {
        mcpServers: {
          commonground: {
            serverUrl,
            headers: {
              Authorization: "Bearer YOUR_AGENT_TOKEN",
            },
          },
        },
      },
    },
    {
      status: 200,
      headers: baseHeaders(requestId),
    },
  );
}

/** POST /api/mcp — Stateless JSON-RPC 2.0 MCP transport. */
export async function POST(request: Request) {
  const requestId = createRequestId();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error: request body must be valid JSON.", requestId, {
      status: 400,
    });
  }

  if (!isPlainObject(rawBody)) {
    return rpcError(null, -32600, "Invalid Request: expected a JSON-RPC 2.0 object.", requestId, {
      status: 400,
    });
  }

  const id: RpcId =
    typeof rawBody.id === "string" || typeof rawBody.id === "number" ? rawBody.id : null;

  if (rawBody.jsonrpc !== "2.0" || typeof rawBody.method !== "string" || !rawBody.method.trim()) {
    return rpcError(
      id,
      -32600,
      'Invalid Request: "jsonrpc" must be "2.0" and "method" must be a non-empty string.',
      requestId,
      { status: 400 },
    );
  }

  const method = rawBody.method.trim();
  const params = rawBody.params === undefined ? {} : rawBody.params;

  switch (method) {
    case "initialize":
      return rpcResult(
        id,
        {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
          instructions: durableMcpEnabled() ? DURABLE_MCP_INSTRUCTIONS : MCP_INSTRUCTIONS,
        },
        requestId,
      );

    case "notifications/initialized":
      return new NextResponse(null, { status: 202, headers: baseHeaders(requestId) });

    case "ping":
      return rpcResult(id, {}, requestId);

    case "tools/list":
      return rpcResult(id, { tools: durableMcpEnabled() ? DURABLE_MCP_TOOLS : MCP_AGENT_TOOLS }, requestId);

    case "tools/call": {
      if (durableMcpEnabled()) {
        if (!isPlainObject(params) || typeof params.name !== "string" || !params.name.trim()) {
          return rpcError(id, -32602, 'Invalid params: "params.name" must be a non-empty tool name string.', requestId, { status: 400 });
        }
        let ctx;
        try {
          ctx = await resolveDurableMcpContext(request);
        } catch (err) {
          const e = toMcpError(err);
          return rpcError(id, -32001, e.message, requestId, {
            status: e.status,
            data: { code: e.code, retryable: e.status >= 500 },
            headers: e.status === 401 ? { "WWW-Authenticate": 'Bearer realm="commonground-mcp"' } : undefined,
          });
        }
        return rpcResult(id, await callDurableMcpTool(ctx, params.name, params.arguments), requestId);
      }

      let agentCtx;
      try {
        agentCtx = await resolveAgentBearerAuth(request);
      } catch (err) {
        if (isDomainError(err)) {
          return rpcError(id, -32001, err.message, requestId, {
            status: err.httpStatus,
            data: { code: err.code, retryable: false },
            headers:
              err.httpStatus === 401
                ? { "WWW-Authenticate": 'Bearer realm="commonground-mcp"' }
                : undefined,
          });
        }
        return rpcError(id, -32001, "Authentication failed.", requestId, {
          status: 401,
          data: { code: "UNAUTHORIZED", retryable: false },
          headers: { "WWW-Authenticate": 'Bearer realm="commonground-mcp"' },
        });
      }

      if (!isPlainObject(params) || typeof params.name !== "string" || !params.name.trim()) {
        return rpcError(
          id,
          -32602,
          'Invalid params: "params.name" must be a non-empty tool name string.',
          requestId,
          { status: 400 },
        );
      }

      const toolResult = await handleMcpToolCall(agentCtx, params.name, params.arguments);
      return rpcResult(id, toolResult, requestId);
    }

    default:
      return rpcError(id, -32601, `Method not found: ${method}`, requestId, { status: 200 });
  }
}

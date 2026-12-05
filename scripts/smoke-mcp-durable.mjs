#!/usr/bin/env node
/**
 * HTTP smoke test for the durable backend (DATABASE_URL set on the server).
 * Usage: node scripts/smoke-mcp-durable.mjs [baseUrl]
 * The base URL must be the origin the server sees (APP_ORIGIN, or `http://localhost:<port>` under `next start`):
 * owner writes are rejected unless the Origin header matches it.
 * Exercises the real routes: owner demo session (cookie), agent credential
 * issuance, and the MCP endpoint with a Bearer agent token.
 * Impact analysis needs a provider key (GEMINI_API_KEY); without one the server must
 * answer AI_UNAVAILABLE rather than a fabricated result, and this script says so.
 */
const base = (process.argv[2] ?? process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) failed++; };
const key = () => crypto.randomUUID();
let cookie = "";
async function rest(method, path, body, auth = {}) {
  const res = await fetch(`${base}/api/v1${path}`, { method, headers: { Origin: base, ...(cookie && !auth.Authorization ? { Cookie: cookie } : {}), ...(method !== "GET" ? { "Idempotency-Key": key(), "Content-Type": "application/json" } : {}), ...auth }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
let rpcId = 0;
async function mcp(token, method, params) {
  const res = await fetch(`${base}/api/mcp`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const tool = async (token, name, args = {}) => (await mcp(token, "tools/call", { name, arguments: args })).json?.result;

const health = await rest("GET", "/health");
check("liveness", health.status === 200 && health.json?.data?.status === "ok");
const discovery = await (await fetch(`${base}/api/mcp`)).json();
check("MCP discovery reports the durable backend", discovery.backend === "durable-postgres", `backend=${discovery.backend}, tools=${discovery.toolCount}`);
check("owner decisions are not MCP tools", !discovery.tools.some((t) => /approve|confirm|activate|reject/.test(t.name)));

const demo = await rest("POST", "/demo/session", { scenarioKey: "post-delete-policy" });
check("owner demo session issues a cookie", demo.status === 200 && cookie.startsWith("cg_session="), `status=${demo.status}`);
const { projectId, context, proposal } = demo.json?.data ?? {};
const snapshot = await rest("GET", `/projects/${projectId}/context`);
check("context is read through the prototype route's durable switch", snapshot.status === 200 && snapshot.json?.data?.contracts?.length > 0, `status=${snapshot.status}`);
check("unauthenticated context read is rejected", (await fetch(`${base}/api/v1/projects/${projectId}/context`)).status === 401);

const agent = (name) => context.agents.find((a) => a.displayName === name).id;
const a = await rest("POST", "/agents/credentials", { agentId: agent("Frontend") });
const b = await rest("POST", "/agents/credentials", { agentId: agent("Backend") });
check("owner issues two project-scoped agent credentials", a.status === 201 && b.status === 201 && a.json.data.token !== b.json.data.token, `status=${a.status}/${b.status}`);
const tokenA = a.json?.data?.token, tokenB = b.json?.data?.token;
check("an agent cannot issue credentials", (await rest("POST", "/agents/credentials", { displayName: "x", program: "y" }, { Authorization: `Bearer ${tokenA}`, Cookie: "" })).status === 403);

check("MCP initialize", (await mcp(null, "initialize", {})).json?.result?.serverInfo != null);
check("MCP tool call without a token is 401", (await mcp(null, "tools/call", { name: "get_context", arguments: {} })).status === 401);
const ctxA = await tool(tokenA, "get_context");
check("client A reads shared context; drift starts UNKNOWN", ctxA?.isError === false && ctxA.structuredContent.data.drift[0]?.status === "UNKNOWN");
const proposed = await tool(tokenB, "propose_change", proposal);
check("client B proposes a requirement change over MCP", proposed?.isError === false && proposed.structuredContent.data.status === "draft");
const change = proposed?.structuredContent?.data;
const seen = await rest("GET", `/changes/${change?.id}`);
check("the owner's browser session sees the agent's proposal (same persisted state)", seen.status === 200 && seen.json?.data?.change?.id === change?.id, `status=${seen.status}`);
const analyzed = await tool(tokenB, "analyze_change", { changeId: change?.id, expectedRevision: change?.revision });
if (!analyzed) check("analyze_change returned a result", false);
else if (analyzed.isError) check("analysis without a usable provider fails honestly", analyzed.structuredContent.error.code === "AI_UNAVAILABLE", `code=${analyzed.structuredContent.error.code}`);
else check("analysis succeeded with the connected analyzer", analyzed.structuredContent.data.analysis?.state === "succeeded");
const inbox = await tool(tokenA, "get_inbox");
check("client A inbox is readable (empty before owner approval)", inbox?.isError === false && Array.isArray(inbox.structuredContent.data.items));
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);

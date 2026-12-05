import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { Database, Sql } from "../src/server/repositories/postgres";
import type { ImpactAnalyzer } from "../src/domain/contracts";
import { hashToken } from "../src/server/auth/context";
import { durableAuth } from "../src/server/auth/durable";
import { callDurableMcpTool, DURABLE_MCP_TOOLS, resolveDurableMcpContext } from "../src/server/mcp/durable";
import { dashboard } from "../src/server/services/dashboard";
import { createBackend } from "../src/server/services/integration";

// Injected test double: the real analyzer is owned by the AI engine and is not exercised here.
const fixtureAnalyzer: ImpactAnalyzer = async (s) => ({ model: "injected-test-double", result: { summary: "Test only", structuralChanges: [], coverage: { registeredTaskCount: 0, analyzedTaskCount: 0, missingInputTaskIds: [], repositoryScanned: false }, findings: s.registeredTasks.map((t) => ({ taskId: t.id, verdict: t.referencesDeclared ? "affected" : "no_evidence", severity: "medium", reason: "Fixture only", derivedBy: "ai", evidence: t.referencesDeclared ? [{ sourceId: t.snippets[0].id, sourceHash: t.snippets[0].sha256, lineStart: 1, lineEnd: 1, quote: t.snippets[0].text }] : [], suggestedActions: [], questions: [] })) } });
const txn = (pg: PGlite): Database => ({ tx: (fn) => pg.transaction((t) => fn({ async rows<R>(text: string, args?: unknown[]) { return (await t.query<R>(text, args)).rows; } } as Sql)) });
const hasCode = (code: string) => (e: unknown) => typeof e === "object" && e !== null && "code" in e && e.code === code;
const BASE = "http://cg.test";
const bearer = (token: string) => new Request(`${BASE}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
const post = (path: string) => new Request(`${BASE}${path}`, { method: "POST" });

type Ctx = { me: { agentId: string }; agents: { id: string; displayName: string }[]; contracts: { id: string; type: string; activeVersionId: string }[]; tasks: { id: string }[]; drift: { status: string }[]; openRequests: number };
type Detail = { change: { revision: number; status: string }; previousContent: string; analysis: { id: string; state: string; result: { findings: { taskId: string; verdict: string }[] } }; recipients: { agentId: string }[] };
type Inbox = { items: { id: string; status: string; revision: number; taskIds: string[]; targetContractVersionId: string; proposedBody: string }[] };
type Receipt = { status: string; revision: number; reportHash: string | null; confirmedReportHash: string | null };

test("two agent clients exchange a change request through persisted state over MCP", async (t) => {
  const pg = new PGlite(); t.after(() => pg.close());
  await pg.exec(await readFile("supabase/migrations/202612050001_intent.sql", "utf8"));
  const db = txn(pg), auth = durableAuth(db);
  const b = createBackend(db, { auth, analyzeImpact: fixtureAnalyzer });
  const getBackend = () => b;
  const mcp = async (token: string, name: string, args: unknown = {}) => callDurableMcpTool(await resolveDurableMcpContext(bearer(token), getBackend), name, args, getBackend);
  const ok = async <T>(token: string, name: string, args: unknown = {}) => { const r = await mcp(token, name, args); assert.equal(r.isError, false, r.content[0].text); return r.structuredContent.data as T; };
  const code = async (token: string, name: string, args: unknown = {}) => { const r = await mcp(token, name, args); assert.equal(r.isError, true, r.content[0].text); return (r.structuredContent.error as { code: string }).code; };

  // Owner session: HttpOnly cookie, identity resolved from the stored credential.
  const demo = await auth.startDemo(post("/api/v1/demo/session"), { scenarioKey: "post-delete-policy" }, "demo");
  const cookie = demo.cookie.split(";")[0];
  assert.match(demo.cookie, /HttpOnly/); assert.match(demo.cookie, /SameSite=Lax/);
  const owner = await auth.resolve(new Request(`${BASE}/api/v1/inbox`, { headers: { cookie } }));
  assert.equal(owner.role, "owner"); assert.equal(owner.projectId, demo.data.projectId);

  // Project-scoped agent credentials: two seeded agents plus a newly registered external one.
  const agentId = (name: string) => demo.data.context.agents.find((a) => a.displayName === name)!.id;
  const frontend = await auth.issueAgentCredential(owner, { agentId: agentId("Frontend") });
  const backend = await auth.issueAgentCredential(owner, { agentId: agentId("Backend") });
  const external = await auth.issueAgentCredential(owner, { displayName: "External CLI", program: "claude-code" });
  await assert.rejects(auth.issueAgentCredential(await auth.resolve(bearer(frontend.token)), { displayName: "Sock puppet", program: "x" }), hasCode("FORBIDDEN"));
  const stored = await db.tx((q) => q.rows<{ token_hash: string }>("select token_hash from cg.credentials"));
  assert.ok(stored.every((r) => /^[a-f0-9]{64}$/.test(r.token_hash)));
  assert.ok(stored.some((r) => r.token_hash === hashToken(frontend.token)));
  assert.ok(!stored.some((r) => r.token_hash === createHash("sha256").update(frontend.token).digest("hex")), "the stored digest must be keyed");

  // Authentication boundaries of the MCP endpoint.
  await assert.rejects(resolveDurableMcpContext(bearer(`cg_agent_${"x".repeat(32)}`), getBackend), hasCode("UNAUTHENTICATED"));
  await assert.rejects(resolveDurableMcpContext(new Request(`${BASE}/api/mcp`, { headers: { cookie } }), getBackend), hasCode("UNAUTHENTICATED"));
  await assert.rejects(resolveDurableMcpContext(bearer(decodeURIComponent(cookie.split("=")[1])), getBackend), hasCode("FORBIDDEN"));
  await assert.rejects(auth.resolve(new Request(`${BASE}/api/v1/inbox`, { headers: { authorization: "Basic abc", cookie } })), hasCode("UNAUTHENTICATED"));
  const viaCookie = await auth.connect(post("/api/v1/session/connect"), { token: frontend.token }, "connect");
  assert.equal(viaCookie.data.projectId, demo.data.projectId);
  // An agent token used from a browser session is labelled as simulated, a Bearer call as real agent activity.
  const inBrowser = await auth.resolve(new Request(`${BASE}/api/v1/inbox`, { headers: { cookie: viaCookie.cookie.split(";")[0] } }));
  assert.equal(inBrowser.role === "agent" && inBrowser.activitySource, "browser_simulated");
  const direct = await auth.resolve(new Request(`${BASE}/api/v1/inbox`, { headers: { authorization: `Bearer ${frontend.token}` } }));
  assert.equal(direct.role === "agent" && direct.activitySource, "agent_rest");
  await assert.rejects(auth.connect(post("/api/v1/session/connect"), { token: "x".repeat(40) }, "bad"), hasCode("UNAUTHENTICATED"));

  // Tool surface: the required tools exist and owner decisions are not exposed.
  const names = DURABLE_MCP_TOOLS.map((tool) => tool.name as string);
  for (const required of ["register_agent", "get_context", "register_task", "propose_change", "analyze_change", "get_inbox", "respond_to_change", "report_completion"]) assert.ok(names.includes(required), required);
  for (const tool of DURABLE_MCP_TOOLS) assert.equal(tool.inputSchema.type, "object", tool.name);
  for (const ownerOnly of ["approve_change", "confirm_report", "activate_change", "reject_change"]) assert.equal(await code(frontend.token, ownerOnly), "NOT_FOUND");

  // Shared context: reading it is not an acknowledgement.
  const before = await ok<Ctx>(frontend.token, "get_context");
  assert.equal(before.me.agentId, frontend.agentId); assert.equal(before.contracts[0].type, "REQUIREMENT");
  assert.equal(before.drift[0].status, "UNKNOWN"); assert.equal(before.openRequests, 0);
  await ok(external.token, "register_agent", { displayName: "Docs agent", program: "codex-cli" });
  // A repeated call without a key acts on current state; it must not replay an older stored result.
  await ok(external.token, "register_agent", { displayName: "Docs agent v2", program: "codex-cli" });
  await ok(external.token, "register_agent", { displayName: "Docs agent", program: "codex-cli" });
  assert.equal((await ok<Ctx>(external.token, "get_context")).agents.find((a) => a.id === external.agentId)?.displayName, "Docs agent");
  const task = await ok<{ id: string; ownerAgentId: string }>(external.token, "register_task", { title: "API docs", description: "Document who may delete posts.", referencesDeclared: true, contractRefs: [{ contractId: before.contracts[0].id, role: "consumer", selectors: [] }], snippets: [] });
  assert.equal(task.ownerAgentId, external.agentId);
  assert.ok((await ok<Ctx>(backend.token, "get_context")).tasks.some((x) => x.id === task.id));

  // One client proposes a natural-language requirement change; only its author may analyze it.
  const change = await ok<{ id: string; revision: number; status: string; proposerAgentId: string }>(backend.token, "propose_change", demo.data.proposal);
  assert.equal(change.status, "draft"); assert.equal(change.proposerAgentId, backend.agentId);
  assert.equal(await code(frontend.token, "analyze_change", { changeId: change.id, expectedRevision: change.revision }), "FORBIDDEN");
  // A provider failure is reported as an error and must not poison an identical retry.
  const noAnalyzer = createBackend(db, { auth });
  const failed = await callDurableMcpTool(await resolveDurableMcpContext(bearer(backend.token), () => noAnalyzer), "analyze_change", { changeId: change.id, expectedRevision: change.revision }, () => noAnalyzer);
  assert.equal(failed.isError, true); assert.equal((failed.structuredContent.error as { code: string }).code, "AI_UNAVAILABLE");
  const analyzed = await ok<Detail>(backend.token, "analyze_change", { changeId: change.id, expectedRevision: change.revision });
  assert.equal(analyzed.analysis.state, "succeeded"); assert.equal(analyzed.change.status, "analyzed");
  assert.equal(analyzed.previousContent, "All authenticated users can delete posts.");

  // The human owner approves through the same services; an agent cannot.
  const affected = analyzed.analysis.result.findings.filter((f) => f.verdict !== "no_evidence").map((f) => f.taskId);
  const plan = (await b.reads.context(owner)).tasks.filter((x) => affected.includes(x.id)).map((x) => ({ agentId: x.ownerAgentId, taskIds: [x.id], required: true, request: "Adapt to the new deletion policy" }));
  const approveInput = { analysisId: analyzed.analysis.id, expectedRevision: analyzed.change.revision, recipientPlan: plan };
  await assert.rejects(b.writes.approve(await auth.resolve(bearer(backend.token)), change.id, approveInput, "agent-approve"), hasCode("FORBIDDEN"));
  const approval = await b.writes.approve(owner, change.id, approveInput, "approve");
  assert.equal(approval.recipients.length, 4);

  // The other client finds the request in its persisted inbox; reading does not acknowledge.
  const request = (await ok<Inbox>(frontend.token, "get_inbox")).items[0];
  assert.equal(request.status, "pending"); assert.equal(request.targetContractVersionId, approval.candidate.id);
  assert.equal(request.proposedBody, "Only authors and administrators can delete posts.");
  const waiting = await ok<Ctx>(frontend.token, "get_context");
  assert.equal(waiting.drift[0].status, "UNKNOWN"); assert.equal(waiting.openRequests, 1);

  // No impersonation, and acknowledgement must be version-specific and carry a handshake.
  const handshake = { understoodIntent: "Only authors and administrators may delete posts.", affectedTasks: request.taskIds, plannedChanges: ["Hide the delete button unless the viewer is the author or an administrator."], concerns: [] as string[], responseStatus: "ACCEPTED" };
  const ack = { recipientId: request.id, expectedRevision: request.revision, action: "acknowledge", targetVersionId: request.targetContractVersionId, handshake };
  assert.equal(await code(backend.token, "respond_to_change", ack), "FORBIDDEN");
  assert.equal(await code(frontend.token, "respond_to_change", { ...ack, targetVersionId: before.contracts[0].activeVersionId }), "INVALID_INPUT");
  assert.equal(await code(frontend.token, "respond_to_change", { ...ack, handshake: undefined }), "INVALID_INPUT");

  // Clarification blocks the request until the owner answers and a revised plan is accepted.
  const blocked = await ok<Receipt>(frontend.token, "respond_to_change", { ...ack, handshake: { ...handshake, responseStatus: "NEEDS_CLARIFICATION", concerns: ["Is a moderator an administrator?"] } });
  assert.equal(blocked.status, "blocked");
  const answered = await b.writes.resolveHandshake(owner, request.id, { expectedRevision: blocked.revision, note: "Moderators are not administrators." }, "answer");
  const acceptedAck = { ...ack, expectedRevision: answered.revision, idempotencyKey: "ack-retry-1" };
  const accepted = await ok<Receipt>(frontend.token, "respond_to_change", acceptedAck);
  assert.equal(accepted.status, "acknowledged");
  // Same key: the stored result is replayed. No key: a new request, which the stale revision rejects.
  assert.equal((await ok<Receipt>(frontend.token, "respond_to_change", acceptedAck)).revision, accepted.revision);
  const staleCode = await code(frontend.token, "respond_to_change", { ...ack, expectedRevision: answered.revision });
  assert.match(staleCode, /REVISION|CONFLICT|STALE/, staleCode);
  assert.equal((await ok<Ctx>(frontend.token, "get_context")).drift[0].status, "SYNCED");
  assert.equal((await ok<Ctx>(backend.token, "get_context")).drift[0].status, "UNKNOWN");

  // Implementation report with evidence; reported is not confirmed, and activation stays blocked.
  const started = await ok<Receipt>(frontend.token, "respond_to_change", { recipientId: request.id, expectedRevision: accepted.revision, action: "start" });
  assert.equal(started.status, "in_progress");
  const report = { recipientId: request.id, expectedRevision: started.revision, targetContractVersionId: request.targetContractVersionId, resolution: "adapted", summary: "Delete button is limited to authors and administrators.", changedPaths: [] as string[], limitations: [] as string[] };
  assert.equal(await code(frontend.token, "report_completion", report), "INVALID_INPUT");
  const reported = await ok<Receipt>(frontend.token, "report_completion", { ...report, commitRef: "abc1234", testCommand: "npm test -- posts", testOutputExcerpt: "12 passed", changedPaths: ["src/PostActions.tsx"] });
  assert.equal(reported.status, "reported"); assert.match(reported.reportHash ?? "", /^[a-f0-9]{64}$/); assert.equal(reported.confirmedReportHash, null);
  const self = await auth.resolve(bearer(frontend.token));
  await assert.rejects(async () => b.writes.review(self, request.id, { expectedRevision: reported.revision, reportHash: reported.reportHash! }, "self-confirm", true), hasCode("FORBIDDEN"));
  await assert.rejects(b.writes.activate(owner, change.id, approval.change.revision, "too-early"), hasCode("RECIPIENTS_NOT_CONFIRMED"));

  // The dashboard shows real external agent activity, and each agent sees only its own request.
  const shown = (await dashboard(db).detail(owner, change.id)).recipients.find((r) => r.id === request.id)!;
  assert.equal(shown.handshake?.source, "mcp"); assert.equal(shown.latestReport?.simulated, false);
  assert.deepEqual((await ok<Detail>(backend.token, "get_change", { changeId: change.id })).recipients.map((r) => r.agentId), [backend.agentId]);

  // Another project's credential cannot see or act on this project.
  const other = await auth.startDemo(post("/api/v1/demo/session"), { scenarioKey: "amount-unit" }, "demo-2");
  const otherOwner = await auth.resolve(new Request(`${BASE}/api/v1/inbox`, { headers: { cookie: other.cookie.split(";")[0] } }));
  const stranger = await auth.issueAgentCredential(otherOwner, { displayName: "Stranger", program: "cli" });
  assert.equal(await code(stranger.token, "get_change", { changeId: change.id }), "NOT_FOUND");
  assert.equal(await code(stranger.token, "respond_to_change", { recipientId: request.id, expectedRevision: 1, action: "start" }), "NOT_FOUND");
  await assert.rejects(auth.issueAgentCredential(otherOwner, { agentId: frontend.agentId }), hasCode("NOT_FOUND"));

  // Revoked and expired credentials stop resolving.
  await db.tx((q) => q.rows("update cg.credentials set revoked_at=now() where agent_id=$1", [stranger.agentId]));
  await assert.rejects(resolveDurableMcpContext(bearer(stranger.token), getBackend), hasCode("UNAUTHENTICATED"));
  await db.tx((q) => q.rows("update cg.credentials set expires_at=now() - interval '1 minute' where agent_id=$1", [external.agentId]));
  await assert.rejects(resolveDurableMcpContext(bearer(external.token), getBackend), hasCode("UNAUTHENTICATED"));
});

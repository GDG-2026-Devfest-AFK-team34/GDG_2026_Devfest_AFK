import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ImpactFindingSchema } from "../src/domain/contracts";
import type { AnalysisResult, AnalysisSnapshot, AuthContext, ImpactAnalyzer } from "../src/domain/contracts";
import type { Database, Sql } from "../src/server/repositories/postgres";
import { createImpactAnalyzer } from "../src/server/analysis/impact-analyzer";
import { analyzeImpact, sha256 } from "../src/server/analysis/index";
import type { AnalysisModel } from "../src/server/analysis/types";
import { durableAuth } from "../src/server/auth/durable";
import { createBackend } from "../src/server/services/integration";

const txn = (pg: PGlite): Database => ({ tx: (fn) => pg.transaction((t) => fn({ async rows<R>(text: string, args?: unknown[]) { return (await t.query<R>(text, args)).rows; } } as Sql)) });
const hasCode = (code: string) => (e: unknown) => typeof e === "object" && e !== null && "code" in e && e.code === code;
const BASE = "http://cg.test";
type ModelRow = { taskId: string; verdict: string; severity: string; reason: string; evidence: { sourceId: string; sourceHash: string; quote: string; lineStart: number; lineEnd: number }[]; suggestedActions: string[]; questions: string[] };
type Stored = { state: string; model: string | null; error_code: string | null; result: AnalysisResult | null };

// Stands in for the language model only: it cites the first line of each task's last registered source,
// and answers `unknown` for a task that has no registered material.
// The engine and the services still verify every citation it returns.
const citingModel: AnalysisModel = async ({ prompt }) => {
  const { tasks } = JSON.parse(prompt) as { tasks: { id: string; snippets: { sourceId: string; sourceHash: string; text: string }[] }[] };
  const findings: ModelRow[] = tasks.map((task) => {
    const source = task.snippets.at(-1);
    if (!source) return { taskId: task.id, verdict: "unknown", severity: "low", reason: "No registered material", evidence: [], suggestedActions: [], questions: ["Can you register the code that uses this contract?"] };
    return { taskId: task.id, verdict: "affected", severity: "medium", reason: "Synthetic model answer for the adapter test",
      evidence: [{ sourceId: source.sourceId, sourceHash: source.sourceHash, quote: source.text.split("\n")[0], lineStart: 1, lineEnd: 1 }],
      suggestedActions: ["Re-check the task against the proposed change."], questions: [] };
  });
  return { findings };
};

async function demo(pg: PGlite, scenarioKey: "post-delete-policy" | "user-name-to-full-name" | "amount-unit", analyzeImpactAdapter: ImpactAnalyzer) {
  const db = txn(pg), auth = durableAuth(db);
  const b = createBackend(db, { auth, analyzeImpact: analyzeImpactAdapter });
  const started = await auth.startDemo(new Request(`${BASE}/api/v1/demo/session`, { method: "POST" }), { scenarioKey }, "demo");
  const agentId = started.data.context.agents[0].id;
  const agent: AuthContext = { projectId: started.data.projectId, actorId: agentId, demo: true, role: "agent", actorKind: "agent", agentId };
  const change = await b.writes.propose(agent, started.data.proposal, "propose");
  const analyses = () => db.tx((q) => q.rows<Stored>("select state,model,error_code,result from cg.analyses where change_id=$1 order by started_at desc,id desc", [change.id]));
  const tasks = await db.tx((q) => q.rows<{ id: string; description: string }>("select id,description from cg.tasks where project_id=$1", [agent.projectId]));
  return { b, agent, change, analyses, tasks };
}

async function database(t: { after(fn: () => unknown): void }) {
  const pg = new PGlite(); t.after(() => pg.close());
  await pg.exec(await readFile("supabase/migrations/202612050001_intent.sql", "utf8"));
  return pg;
}

test("requirement change: verified findings cite the registered task text", async (t) => {
  const pg = await database(t);
  let prompts = 0;
  const model: AnalysisModel = async (request) => { prompts++; assert.match(request.prompt, /"intentType":"REQUIREMENT"/); return citingModel(request); };
  const { b, agent, change, analyses, tasks } = await demo(pg, "post-delete-policy", createImpactAnalyzer({ model, modelName: "test-double" }));
  await b.writes.analyze(agent, change.id, change.revision, "analyze");
  const [saved] = await analyses();
  assert.equal(saved.state, "succeeded", saved.error_code ?? ""); assert.equal(saved.model, "test-double"); assert.equal(prompts, 1);
  const result = saved.result!;
  assert.equal(result.findings.length, tasks.length); assert.ok(tasks.length > 0);
  for (const finding of result.findings) {
    const task = tasks.find((x) => x.id === finding.taskId)!;
    assert.equal(finding.derivedBy, "ai"); assert.equal(finding.evidence[0].sourceId, "@task-description");
    assert.equal(finding.evidence[0].sourceHash, sha256(task.description)); assert.ok(task.description.includes(finding.evidence[0].quote));
  }
  assert.deepEqual(result.structuralChanges, [{ path: "", kind: "modified", before: "All authenticated users can delete posts.", after: "Only authors and administrators can delete posts." }]);
  assert.match(result.summary, new RegExp(`등록된 작업 ${tasks.length}개 분석: 영향 ${tasks.length}개`));
  assert.equal(result.coverage.repositoryScanned, false);
});

test("a fabricated quote or a missing provider key is an error, never a result", async (t) => {
  const pg = await database(t);
  const lying: AnalysisModel = async (request) => {
    const output = await citingModel(request) as { findings: ModelRow[] };
    output.findings[0].evidence[0].quote = "text that is not in the registered task";
    return output;
  };
  const fabricated = await demo(pg, "post-delete-policy", createImpactAnalyzer({ model: lying }));
  await assert.rejects(async () => fabricated.b.writes.analyze(fabricated.agent, fabricated.change.id, fabricated.change.revision, "analyze"), hasCode("AI_OUTPUT_INVALID"));
  assert.deepEqual((await fabricated.analyses()).map(({ state, error_code }) => [state, error_code]), [["failed", "AI_OUTPUT_INVALID"]]);

  const key = process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY;
  t.after(() => { if (key !== undefined) process.env.GEMINI_API_KEY = key; });
  const unconfigured = await demo(pg, "post-delete-policy", createImpactAnalyzer());
  await assert.rejects(async () => unconfigured.b.writes.analyze(unconfigured.agent, unconfigured.change.id, unconfigured.change.revision, "analyze"), hasCode("AI_UNAVAILABLE"));
  assert.deepEqual((await unconfigured.analyses()).map(({ state, error_code, result }) => [state, error_code, result]), [["failed", "AI_UNAVAILABLE", null]]);
});

test("API contract change goes through the engine: structural diff plus verified findings", async (t) => {
  const pg = await database(t);
  const { b, agent, change, analyses, tasks } = await demo(pg, "amount-unit", createImpactAnalyzer({ model: citingModel, modelName: "test-double" }));
  await b.writes.analyze(agent, change.id, change.revision, "analyze");
  const [saved] = await analyses();
  assert.equal(saved.state, "succeeded", saved.error_code ?? "");
  const result = saved.result!;
  assert.ok(result.structuralChanges.length > 0);
  assert.ok(result.structuralChanges.every(({ kind, path }) => ["added", "removed", "modified"].includes(kind) && path.startsWith("/")));
  assert.equal(result.findings.length, tasks.length);
  assert.ok(result.findings.every((finding) => finding.evidence.every(({ sourceId }) => !sourceId.includes(finding.taskId))), "source ids are restored");
  assert.deepEqual(result.structuralChanges.map(({ path, kind }) => [path, kind]), [["/description", "modified"]]);
  // A task with registered material is assessed; a task with none stays unknown and is listed as missing input.
  assert.deepEqual(result.findings.map(({ verdict }) => verdict).sort(), ["affected", "unknown"]);
  const unknown = result.findings.find(({ verdict }) => verdict === "unknown")!;
  assert.equal(unknown.derivedBy, "rule"); assert.deepEqual(result.coverage.missingInputTaskIds, [unknown.taskId]);
});

// Known gap, not hidden by the adapter: delete this test when the engine accepts `format`.
test("known gap: the engine rejects the `format` keyword used by the user-name-to-full-name demo contract", async (t) => {
  const pg = await database(t);
  const { b, agent, change, analyses } = await demo(pg, "user-name-to-full-name", createImpactAnalyzer({ model: citingModel }));
  await assert.rejects(async () => b.writes.analyze(agent, change.id, change.revision, "analyze"), hasCode("UNSUPPORTED_CONTRACT"));
  assert.deepEqual((await analyses()).map(({ state, error_code, result }) => [state, error_code, result]), [["failed", "UNSUPPORTED_CONTRACT", null]]);
});

test("why the adapter exists: the engine alone rejects the durable snapshot shape", async () => {
  const neverCalled: AnalysisModel = async () => { throw new Error("the model must not be reached"); };
  const source = (text: string) => ({ id: "@task-description", path: "registered-task.md", text, sha256: sha256(text), capturedAt: "1970-01-01T00:00:00.000Z" });
  const task = (id: string, description: string) => ({ id, ownerAgentId: `agent-${id}`, title: id, description, revision: 1, referencesDeclared: false, contractRefs: [], snippets: [source(description)] });
  const base = { contractId: "c1", proposalRevision: 1, projectContextRevision: 1, baseVersionId: "v1", reason: "Prevent unauthorized deletion." };
  const document = { contractKey: "users.get", method: "GET" as const, path: "/users", description: "", responseSchema: { type: "object", properties: { name: { type: "string" } } } };

  const plainText = await analyzeImpact({ ...base, active: "All authenticated users can delete posts.", proposed: "Only authors and administrators can delete posts.", tasks: [task("t1", "Show the delete button.")] }, { model: neverCalled });
  assert.equal(plainText.state, "failed"); assert.equal(plainText.state === "failed" && plainText.error.code, "INVALID_INPUT");

  const sharedSourceId = await analyzeImpact({ ...base, active: document, proposed: { ...document, path: "/members" }, tasks: [task("t1", "Show users."), task("t2", "Export users.")] }, { model: neverCalled });
  assert.equal(sharedSourceId.state, "failed"); assert.equal(sharedSourceId.state === "failed" && sharedSourceId.error.code, "INVALID_INPUT");
});

// A snapshot as the services build it, for calling the adapter directly.
function contractSnapshot(options: { properties: number; method?: string }): AnalysisSnapshot {
  const taskId = randomUUID(), contractId = randomUUID();
  const document = (type: string) => ({ contractKey: "orders.read", method: options.method ?? "GET", path: "/api/orders/{id}", description: "Read an order",
    responseSchema: { type: "object", properties: Object.fromEntries(Array.from({ length: options.properties }, (_, i) => [`field${i}`, { type }])) } });
  const text = "const total = order.field0;";
  return {
    changeId: randomUUID(), contractId, proposalRevision: 1, projectContextRevision: 1, baseVersionId: randomUUID(), proposedBodyHash: sha256("proposed"),
    taskRevisions: [{ taskId, revision: 1 }], analyzedTaskIds: [taskId], repositoryScanned: false, reason: "Change every field type.",
    intentType: "API_CONTRACT", baseContract: document("string"), proposedContract: document("integer"),
    registeredTasks: [{ id: taskId, ownerAgentId: randomUUID(), title: "Order view", description: "Show an order", revision: 1, referencesDeclared: true,
      contractRefs: [{ contractId, role: "consumer", selectors: [""] }],
      snippets: [{ id: "s1", path: "src/Order.tsx", text, sha256: sha256(text), capturedAt: "2026-12-05T00:00:00.000Z" }] }],
  } as AnalysisSnapshot;
}
const analyzeDirect = (snapshot: AnalysisSnapshot, model: AnalysisModel = citingModel) => createImpactAnalyzer({ model })(snapshot, new AbortController().signal);
// A model that cannot tell: the engine then keeps its own rule finding, one action per changed path.
const unsureModel: AnalysisModel = async ({ prompt }) => {
  const { tasks } = JSON.parse(prompt) as { tasks: { id: string }[] };
  return { findings: tasks.map(({ id }) => ({ taskId: id, verdict: "unknown", severity: "low", reason: "Synthetic: cannot tell", evidence: [], suggestedActions: [], questions: ["Which fields does this task read?"] })) };
};

test("review: engine output larger than the finding schema allows is shortened, not rejected", async () => {
  const { result } = await analyzeDirect(contractSnapshot({ properties: 15 }), unsureModel);
  assert.equal(result.structuralChanges.length, 15);
  for (const finding of result.findings) {
    const parsed = ImpactFindingSchema.safeParse(finding);
    assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  }
  const [finding] = result.findings;
  assert.equal(finding.verdict, "affected"); assert.equal(finding.derivedBy, "rule");
  assert.equal(finding.suggestedActions.length, 12); assert.match(finding.suggestedActions[11], /외 4건은 길이 제한으로 생략/);
});

test("review: a contract the services accept but the engine cannot parse is UNSUPPORTED_CONTRACT, not a caller error", async () => {
  await assert.rejects(async () => analyzeDirect(contractSnapshot({ properties: 1, method: "HEAD" })), hasCode("UNSUPPORTED_CONTRACT"));
});

test("review: a task that repeats a snippet id is still analyzed and cites the original id", async () => {
  const snapshot = contractSnapshot({ properties: 1 });
  const repeated = { ...snapshot, registeredTasks: snapshot.registeredTasks.map((task) => ({ ...task, snippets: [...task.snippets, { ...task.snippets[0] }] })) } as AnalysisSnapshot;
  const { result } = await analyzeDirect(repeated);
  assert.equal(result.findings.length, 1); assert.equal(result.findings[0].verdict, "affected");
  assert.ok(result.findings[0].evidence.every(({ sourceId }) => sourceId === "s1"));
});

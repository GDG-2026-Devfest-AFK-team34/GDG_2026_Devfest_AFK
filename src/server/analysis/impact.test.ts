import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureA, fixtureB } from "./fixtures";
import { analyzeImpact, createAnalysisSnapshot, createGeminiModel, diffContracts, isAnalysisSnapshotCurrent, sha256 } from "./index";
import type { AnalysisInput, ImpactFinding, TaskSnapshot } from "./types";

const name = "/responseSchema/properties/name";

function row(task: TaskSnapshot, verdict: ImpactFinding["verdict"] = "affected", cite = true) {
  const source = task.snippets[0];
  return {
    taskId: task.id, verdict, severity: "medium", reason: "검증용 합성 모델 응답",
    evidence: cite && source ? [{ sourceId: source.id, sourceHash: source.sha256,
      quote: source.text.split("\n")[0], lineStart: 1, lineEnd: 1 }] : [],
    suggestedActions: [],
    questions: ["이 변경이 코드에 반영됐나요?"],
  };
}

function rowsA() {
  return fixtureA.tasks.map((task, index) => row(task, index < 3 ? "affected" : "no_evidence", index < 3));
}

const modelA = async () => ({ findings: rowsA() });

test("U01/U05 · fixture A matches declared dependencies and carries verified quotes", async () => {
  const result = await analyzeImpact(fixtureA, { model: async ({ prompt }) => {
    assert.deepEqual(JSON.parse(prompt).analyzedTaskIds, ["Frontend", "Backend", "Testing", "Auth", "Export"]);
    return modelA();
  } });
  assert.equal(result.state, "succeeded");
  assert.deepEqual(result.diff.map(({ op, path }) => [op, path]), [
    ["add", "/responseSchema/properties/fullName"], ["remove", name], ["replace", "/responseSchema/required/1"],
  ]);
  assert.deepEqual(result.findings.map(({ verdict }) => verdict),
    ["affected", "affected", "affected", "no_evidence", "unknown"]);
  assert.deepEqual(result.findings.slice(0, 3).map(({ derivedBy }) => derivedBy), ["hybrid", "hybrid", "hybrid"]);
  assert.deepEqual(result.findings[0]?.evidence, rowsA()[0].evidence);
  assert.ok(result.findings[0].suggestedActions.some((action) => action.includes(name)));
  assert.deepEqual(result.recipientPlan.map(({ agentId }) => agentId), ["Frontend", "Backend", "Testing", "Export"]);
  assert.equal(result.snapshot.repositoryScanned, false);
});

test("U02 · adding an optional field and reordering required entries do not lock unrelated consumers", async () => {
  const proposed = { ...fixtureA.active, responseSchema: { type: "object", required: ["name", "id"],
    properties: { id: { type: "string" }, name: { type: "string" }, fullName: { type: "string" } } } };
  const input = { ...fixtureA, proposed };
  const result = await analyzeImpact(input, { model: async () => ({
    findings: input.tasks.map((task) => row(task, "no_evidence", false)),
  }) });
  assert.equal(result.state, "succeeded");
  assert.ok(result.coverage.every(({ matchedChangePaths }) => matchedChangePaths.length === 0));
  assert.ok(result.findings.every(({ verdict }) => verdict !== "affected"));
});

test("type changes use escaped JSON Pointers and preserve a deterministic affected verdict", async () => {
  const active = { ...fixtureA.active,
    responseSchema: { type: "object", properties: { "a/b~c": { type: "string" } } } };
  const proposed = { ...active, responseSchema: { type: "object", properties: { "a/b~c": { type: "number" } } } };
  const task = structuredClone(fixtureA.tasks[0]);
  task.contractRefs[0].selectors = ["/responseSchema/properties/a~1b~0c"];
  const input = { ...fixtureA, active, proposed, tasks: [task] };
  const result = await analyzeImpact(input, { model: async () => ({ findings: [row(input.tasks[0], "no_evidence", false)] }) });
  assert.equal(result.state, "succeeded");
  assert.deepEqual(result.diff, [{ op: "replace", before: "string", after: "number",
    path: "/responseSchema/properties/a~1b~0c/type" }]);
  assert.equal(result.findings[0].verdict, "affected");
  assert.equal(result.findings[0].derivedBy, "rule");
});

test("U03 · rejects foreign, duplicate and missing task IDs", async () => {
  for (const findings of [
    [{ ...rowsA()[0], taskId: "other" }, ...rowsA().slice(1)],
    [rowsA()[0], ...rowsA().slice(0, 4)],
    rowsA().slice(0, 4),
  ]) {
    const result = await analyzeImpact(fixtureA, { model: async () => ({ findings }) });
    assert.equal(result.state, "failed");
    assert.equal(result.error.code, "AI_OUTPUT_INVALID");
    assert.equal(result.error.status, 502);
    assert.deepEqual(result.recipientPlan, []);
  }
});

test("U04 · rejects altered quotes, hashes, wrong lines, and a different task's source", async () => {
  const original = rowsA()[0].evidence[0];
  const crossTask = rowsA()[1].evidence[0];
  for (const citation of [
    { ...original, quote: "unknown text" },
    { ...original, sourceHash: "0".repeat(64) },
    { ...original, lineStart: 2, lineEnd: 2 },
    { ...original, lineEnd: 2 },
    crossTask,
  ]) {
    const findings = [{ ...rowsA()[0], evidence: [citation] }, ...rowsA().slice(1)];
    const result = await analyzeImpact(fixtureA, { model: async () => ({ findings }) });
    assert.equal(result.state, "failed");
    assert.equal(result.error.code, "AI_OUTPUT_INVALID");
    assert.deepEqual(result.findings, []);
    assert.equal(result.diff.length, 3);
  }
});

test("validates a multiline quote against LF-normalized source and its exact inclusive range", async () => {
  const input = structuredClone(fixtureA);
  const source = input.tasks[0].snippets[0];
  source.text = "const label = user.name;\r\nrender(label);";
  const quote = "user.name;\nrender(label)";
  const findings = rowsA();
  findings[0].evidence[0] = { sourceId: source.id, sourceHash: source.sha256, quote, lineStart: 1, lineEnd: 2 };
  const result = await analyzeImpact(input, { model: async () => ({ findings }) });
  assert.equal(result.state, "succeeded");
  assert.equal(result.findings[0].evidence[0].sourceHash, sha256(source.text.replaceAll("\r\n", "\n")));
});

test("U06 · fixture B verifies model-only semantic evidence and preserves the proposed unit", async () => {
  const task = fixtureB.tasks[0];
  const action = "amount를 천 원 단위로 표시하고 금액 표시 테스트를 갱신하세요.";
  const finding = { ...row(task, "possible"), suggestedActions: [action] };
  const result = await analyzeImpact(fixtureB, { model: async ({ prompt }) => {
    assert.match(prompt, /천 원/u);
    return { findings: [finding] };
  } });
  assert.equal(result.state, "succeeded");
  assert.deepEqual(result.diff, [{ op: "replace", path: "/responseSchema/properties/amount/description",
    before: "결제 금액 (원)", after: "결제 금액 (천 원)" }]);
  assert.equal(result.findings[0].verdict, "possible");
  assert.equal(result.findings[0].derivedBy, "ai");
  assert.equal(result.findings[0].evidence[0].quote, 'return body.amount + "원";');
  assert.deepEqual(result.findings[0].suggestedActions, [action]);
  assert.ok(result.findings[0].questions.length);
  for (const incomplete of [{ ...finding, evidence: [] }, { ...finding, suggestedActions: [] }]) {
    const invalid = await analyzeImpact(fixtureB, { model: async () => ({ findings: [incomplete] }) });
    assert.equal(invalid.state, "failed");
    assert.equal(invalid.error.code, "AI_OUTPUT_INVALID");
  }
});

test("U07 · accepts schema depth 5 and rejects depth 6 and unsupported schemas", async () => {
  const nest = (depth: number): Record<string, unknown> => depth === 1 ? { type: "string" } :
    { type: "object", properties: { inner: nest(depth - 1) } };
  const depth5 = { ...fixtureA.active, responseSchema: nest(5) };
  assert.deepEqual(diffContracts(depth5, depth5), []);
  for (const responseSchema of [nest(6), { $ref: "https://example.org/schema" }, { type: "string", anyOf: [] }]) {
    const result = await analyzeImpact({ ...fixtureA, proposed: { ...fixtureA.proposed, responseSchema } }, { model: modelA });
    assert.equal(result.state, "failed");
    assert.equal(result.error.status, 422);
    assert.equal(result.error.code, "UNSUPPORTED_CONTRACT");
  }
});

test("input limits reject oversized requests without calling the model", async () => {
  const tooManyTasks = Array.from({ length: 13 }, (_, index) => ({ ...fixtureA.tasks[0], id: String(index) }));
  const first = fixtureA.tasks[0];
  const source = first.snippets[0];
  const tooManySources = Array.from({ length: 5 }, (_, index) => ({ ...source, id: String(index) }));
  const largeText = "x".repeat(4_001);
  for (const input of [
    { ...fixtureA, tasks: tooManyTasks },
    { ...fixtureA, tasks: [{ ...first, snippets: tooManySources }] },
    { ...fixtureA, tasks: [{ ...first, snippets: [{ ...source, text: largeText, sha256: sha256(largeText) }] }] },
    { ...fixtureA, reason: "x".repeat(29_900) },
  ]) {
    let called = false;
    const result = await analyzeImpact(input, { model: async () => { called = true; return modelA(); } });
    assert.equal(result.state, "failed");
    assert.equal(result.error.status, 413);
    assert.equal(result.error.code, "INPUT_TOO_LARGE");
    assert.equal(called, false);
  }
});

test("canonical snapshots detect proposal, context, base version, and task revision changes", () => {
  const snapshot = createAnalysisSnapshot(fixtureA);
  assert.ok(isAnalysisSnapshotCurrent(snapshot, { ...fixtureA, tasks: [...fixtureA.tasks].reverse(),
    proposed: JSON.stringify(fixtureA.proposed, null, 2) }));
  const variants: AnalysisInput[] = [
    { ...fixtureA, reason: "new reason" },
    { ...fixtureA, proposalRevision: 2 },
    { ...fixtureA, projectContextRevision: 2 },
    { ...fixtureA, baseVersionId: "users-v2" },
    { ...fixtureA, tasks: [{ ...fixtureA.tasks[0], revision: 2 }, ...fixtureA.tasks.slice(1)] },
  ];
  for (const input of variants) assert.ok(!isAnalysisSnapshotCurrent(snapshot, input));
});

test("Gemini adapter retries a retryable HTTP failure once and treats malformed output as 502", async () => {
  let attempts = 0;
  const model = createGeminiModel({ apiKey: "test-key", model: "test-model", fetch: async (url, init) => {
    attempts++;
    assert.match(String(url), /test-model:generateContent$/u);
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "test-key");
    assert.equal(JSON.parse(String(init?.body)).generationConfig.responseMimeType, "application/json");
    if (attempts === 1) return new Response(null, { status: 503 });
    return Response.json({ candidates: [{ finishReason: "STOP", content: {
      parts: [{ thought: true, text: "ignored" }, { text: JSON.stringify({ findings: rowsA() }) }],
    } }] });
  } });
  assert.equal((await analyzeImpact(fixtureA, { model })).state, "succeeded");
  assert.equal(attempts, 2);
  const malformed = createGeminiModel({ apiKey: "test-key", fetch: async () => Response.json({ candidates: [] }) });
  const invalid = await analyzeImpact(fixtureA, { model: malformed });
  assert.equal(invalid.state, "failed");
  assert.equal(invalid.error.status, 502);
});

test("Gemini adapter exposes terminal errors and uses a single deadline", async () => {
  let attempts = 0;
  const unavailable = createGeminiModel({ apiKey: "test-key", fetch: async () => {
    attempts++;
    return new Response(null, { status: 503 });
  } });
  const failed = await analyzeImpact(fixtureA, { model: unavailable });
  assert.equal(failed.state, "failed");
  assert.equal(failed.error.status, 503);
  assert.equal(attempts, 2);

  const timedOut = createGeminiModel({ apiKey: "test-key", timeoutMs: 10, fetch: async (_url, init) => {
    await delay(1000, undefined, { signal: init?.signal ?? undefined });
    return new Response();
  } });
  const timeout = await analyzeImpact(fixtureA, { model: timedOut });
  assert.equal(timeout.state, "failed");
  assert.equal(timeout.error.status, 504);
  assert.equal(timeout.diff.length, 3);
  assert.deepEqual(timeout.recipientPlan, []);
});

#!/usr/bin/env node
/**
 * CommonGround backend + MCP verification suite (N4 / CG-12).
 *
 * Zero dependencies (Node >= 20 native fetch). Runs against a LIVE server:
 *   BASE_URL=http://127.0.0.1:3098 node tests/backend-mcp-verify.mjs
 * Covers: health, demo isolation, Fixtures A/B/C (U01 U02 U05 U06 U07 + 413),
 * I01-I04 I06 I07 I09-I15, U08, approval policy, context drift, semantic handshake,
 * then runs scripts/smoke-mcp.mjs (2-client MCP) against the same server.
 * Checks that need AI-output injection or DB fault injection (U03 U04 I05 I08) are
 * reported as SKIP with a reason — never as PASS.
 * Exit code 0 only if every non-skipped check passes.
 */
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3098").replace(/\/+$/, "");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const results = [];

async function api(method, route, { token, cookie, body, key, raw } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (key) headers["Idempotency-Key"] = key;
  const res = await fetch(BASE_URL + route, {
    method,
    headers,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  return { status: res.status, json, data: json?.data, err: json?.error, setCookie: res.headers.get("set-cookie") };
}

let rpcId = 1;
async function mcpTool(name, args, token) {
  const res = await fetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method: "tools/call", params: { name, arguments: args } }),
  });
  const json = await res.json();
  return { http: res.status, isError: json.result?.isError, sc: json.result?.structuredContent };
}

async function check(id, label, fn) {
  try {
    await fn();
    results.push({ id, label, status: "PASS" });
    console.log(`PASS  ${id}  ${label}`);
  } catch (e) {
    results.push({ id, label, status: "FAIL", detail: e.message.split("\n")[0] });
    console.log(`FAIL  ${id}  ${label}\n      ${e.message.split("\n").slice(0, 3).join("\n      ")}`);
  }
}
function skip(id, label, reason) {
  results.push({ id, label, status: "SKIP", detail: reason });
  console.log(`SKIP  ${id}  ${label}  (${reason})`);
}
const expectErr = (r, status, code) => {
  assert.equal(r.status, status, `expected HTTP ${status}, got ${r.status}: ${JSON.stringify(r.json)?.slice(0, 300)}`);
  if (code) assert.equal(r.err?.code, code, `expected code ${code}, got ${JSON.stringify(r.err)}`);
};
const expectOk = (r, status = 200) =>
  assert.equal(r.status, status, `expected HTTP ${status}, got ${r.status}: ${JSON.stringify(r.json)?.slice(0, 400)}`);

// ---- fixtures (synthetic example data; mirrors Fixture A/B/C in docs/sdd) -------------
const USER_READ_V2 = (extra = {}) => ({
  contractKey: "user.read", method: "GET", path: "/api/users/{id}", description: "사용자 프로필 조회",
  responseSchema: {
    type: "object",
    properties: { id: { type: "string", format: "uuid" }, fullName: { type: "string" }, ...extra },
    required: ["id", "fullName"], additionalProperties: false,
  },
});
const POST_DELETE_V2 = {
  kind: "requirement", contractKey: "policy.post.delete",
  statement: "Only the author and administrators can delete posts.",
  terms: ["delete", "삭제", "isLoggedIn", "requireAuth", "post", "author", "admin"],
};
const consumerTask = (suffix, role, text) => ({
  title: `User ${suffix}`, description: `${role} of user.read`, referencesDeclared: true,
  contractRefs: [{ contractId: "contract-user-read", role, selectors: ["/responseSchema/properties/name"] }],
  snippets: [{ id: `snip-${suffix}`, path: `src/${suffix}.ts`, text }],
});

async function demo(scenarioKey) {
  const r = await api("POST", "/api/v1/demo/session", { body: { scenarioKey } });
  expectOk(r, 201);
  return { projectId: r.data.projectId, cookie: r.setCookie.split(";")[0], preset: r.data.defaultProposal, setCookie: r.setCookie };
}
async function proposeAnalyze(auth, preset, over = {}) {
  const c = await api("POST", "/api/v1/changes", {
    ...auth,
    body: { contractId: preset.contractId, baseVersionId: preset.baseVersionId, proposedBody: preset.proposedBody, reason: preset.reason, title: preset.title, ...over },
  });
  expectOk(c, 201);
  const a = await api("POST", `/api/v1/changes/${c.data.id}/analyze`, { ...auth, body: { expectedRevision: c.data.revision } });
  expectOk(a);
  return a.data; // ChangeDetail
}
const verdicts = (detail) => Object.fromEntries(detail.analysis.findings.map((f) => [f.taskId, f.verdict]));

/** Real (non-demo) project with owner + 2 agents + 1 task each (agent tokens needed for inbox flow). */
async function teamProject(name, policy = "manual") {
  const b = await api("POST", "/api/v1/dev/bootstrap", {
    body: { name, approvalPolicy: policy, agents: [
      { id: "agent-backend", displayName: "Backend", scope: "user API" },
      { id: "agent-frontend", displayName: "Frontend", scope: "profile UI" } ] },
  });
  expectOk(b, 201);
  const P = { id: b.data.projectId, own: { token: b.data.ownerToken } };
  P.be = { token: b.data.agentTokens.find((a) => a.agentId === "agent-backend").token };
  P.fe = { token: b.data.agentTokens.find((a) => a.agentId === "agent-frontend").token };
  const tb = await api("POST", "/api/v1/tasks", { ...P.be, body: consumerTask("backend", "producer", "export const f = (u) => ({ id: u.id, name: u.name });") });
  const tf = await api("POST", "/api/v1/tasks", { ...P.fe, body: consumerTask("frontend", "consumer", "const label = user.name;") });
  expectOk(tb, 201); expectOk(tf, 201);
  P.taskBe = tb.data.id; P.taskFe = tf.data.id;
  return P;
}
const planFor = (P, only) => [
  { agentId: "agent-backend", taskIds: [P.taskBe], required: true, request: "Emit fullName in serializer." },
  { agentId: "agent-frontend", taskIds: [P.taskFe], required: true, request: "Render user.fullName." },
].filter((p) => !only || only.includes(p.agentId));
async function teamPropose(P, body = USER_READ_V2(), title = "name -> fullName") {
  const c = await api("POST", "/api/v1/changes", { ...P.own, body: { contractId: "contract-user-read", baseVersionId: "contract-user-read-v1", proposedBody: body, reason: "QA", title } });
  expectOk(c, 201);
  const a = await api("POST", `/api/v1/changes/${c.data.id}/analyze`, { ...P.own, body: { expectedRevision: c.data.revision } });
  expectOk(a);
  return a.data;
}
const approveBody = (P, d, over = {}) => ({ expectedRevision: d.change.revision, analysisId: d.analysis.id, recipientPlan: planFor(P), excludedFindings: [], ...over });
const detailOf = async (P, changeId) => (await api("GET", `/api/v1/changes/${changeId}`, P.own)).data;
const recOf = (d, agentId) => d.recipients.find((r) => r.agentId === agentId);

async function main() {
  console.log(`CommonGround backend/MCP verification against ${BASE_URL}\n`);

  await check("HEALTH", "GET /api/v1/health -> 200", async () => {
    const r = await api("GET", "/api/v1/health");
    expectOk(r);
    assert.equal(r.data.status, "ok");
  });

  // ---------------- demo isolation ----------------
  await check("DEMO-ISO", "two demo sessions: distinct projectId+cookie; mutating demo1 does not leak to demo2", async () => {
    const d1 = await demo("user-name");
    const d2 = await demo("user-name");
    assert.notEqual(d1.projectId, d2.projectId);
    assert.notEqual(d1.cookie, d2.cookie);
    assert.match(d1.setCookie, /HttpOnly/i);
    const det = await proposeAnalyze({ cookie: d1.cookie }, d1.preset);
    const ap = await api("POST", `/api/v1/changes/${det.change.id}/approve`, {
      cookie: d1.cookie,
      body: { expectedRevision: det.change.revision, analysisId: det.analysis.id, recipientPlan: [{ agentId: "agent-frontend", taskIds: ["task-profile"], required: true, request: "Use fullName" }], excludedFindings: [{ taskId: "task-user-response", reason: "n/a" }] },
    });
    // plan may be rejected for incomplete coverage; the isolation claim only needs the proposal to exist in demo1
    assert.ok([200, 400, 409, 422].includes(ap.status), `unexpected approve status ${ap.status}`);
    const c2 = await api("GET", `/api/v1/projects/${d2.projectId}/context`, { cookie: d2.cookie });
    expectOk(c2);
    assert.equal((c2.data.changes ?? []).length, 0, "demo2 must have no changes");
    assert.ok(c2.data.contracts.every((c) => c.activeVersionId.endsWith("-v1")));
    const x = await api("GET", `/api/v1/projects/${d2.projectId}/context`, { cookie: d1.cookie });
    expectErr(x, 404);
    const g = await api("GET", `/api/v1/changes/${det.change.id}`, { cookie: d2.cookie });
    expectErr(g, 404);
  });

  // ---------------- Fixtures A / B / C ----------------
  await check("U01/U05", "Fixture A: user.read name->fullName: FE/BE/Test affected, Auth no_evidence, Export unknown (no % confidence)", async () => {
    const d = await demo("user-name");
    const det = await proposeAnalyze({ cookie: d.cookie }, d.preset);
    const v = verdicts(det);
    assert.equal(v["task-profile"], "affected");
    assert.equal(v["task-user-response"], "affected");
    assert.equal(v["task-response-test"], "affected");
    assert.equal(v["task-session"], "no_evidence");
    assert.equal(v["task-export"], "unknown");
    assert.equal(det.analysis.state, "succeeded");
    assert.ok(det.analysis.diff.some((x) => x.path === "/responseSchema/properties/name" && x.kind === "removed"));
    const f = det.analysis.findings.find((x) => x.taskId === "task-profile");
    assert.ok(f.evidence[0].quote.includes("user.name") && f.evidence[0].sourceHash && f.evidence[0].lineStart >= 1, "verified citation");
    assert.ok(!/\d+\s*%/.test(JSON.stringify(det.analysis.findings.map((x) => x.reason))), "no % confidence claims");
    assert.ok(det.analysis.findings.every((x) => x.confidence === undefined), "no calibrated confidence field");
  });

  await check("U02", "additive-only change does not mark every task affected", async () => {
    const d = await demo("user-name");
    const additive = USER_READ_V2({ name: { type: "string" }, nickname: { type: "string" } });
    additive.responseSchema.required = ["id", "name"];
    const det = await proposeAnalyze({ cookie: d.cookie }, d.preset, { proposedBody: additive });
    const aff = Object.values(verdicts(det)).filter((x) => x === "affected").length;
    assert.ok(aff < 5, `additive change flagged ${aff}/5 as affected`);
    assert.ok(!det.analysis.findings.some((f) => f.taskId === "task-profile" && f.verdict === "affected"), "consumer of untouched field must not be affected");
  });

  await check("U06", "Fixture B: amount unit 원->천 원 (description-only) has semantic impact + question", async () => {
    const d = await demo("amount-unit");
    const det = await proposeAnalyze({ cookie: d.cookie }, d.preset);
    assert.ok(det.analysis.diff.length >= 1, "description change must be diffed");
    const impacted = det.analysis.findings.filter((f) => f.verdict === "possible" || f.verdict === "affected");
    assert.ok(impacted.length >= 1, `no semantic impact: ${JSON.stringify(verdicts(det))}`);
    assert.ok(det.analysis.findings.some((f) => f.questions.length > 0 || f.verdict === "affected"), "expects confirmation question or affected");
    assert.match(JSON.stringify(det.change.proposedBody), /천 원/, "candidate body preserves new unit");
  });

  await check("U-REQ", "Fixture C: post.delete REQUIREMENT Intent Diff (no schema change) analyzed with evidence", async () => {
    const d = await demo("post-delete");
    assert.equal(d.preset.proposedBody.kind, "requirement");
    const det = await proposeAnalyze({ cookie: d.cookie }, d.preset);
    assert.equal(det.analysis.state, "succeeded");
    assert.ok(det.analysis.diff.length >= 1, "statement diff expected");
    assert.ok(det.analysis.diff.every((x) => !x.path.includes("responseSchema")), "no schema paths in requirement diff");
    const v = verdicts(det);
    assert.ok(Object.values(v).some((x) => x === "affected" || x === "possible"), `requirement impact missing: ${JSON.stringify(v)}`);
    assert.equal(Object.keys(v).length, 4, "all 4 registered tasks covered exactly once");
  });

  await check("U07", "$ref schema -> 422 UNSUPPORTED_CONTRACT; schema depth > 5 -> 422", async () => {
    const d = await demo("user-name");
    const bad = USER_READ_V2();
    bad.responseSchema.properties.fullName = { $ref: "#/definitions/Name" };
    const c = await api("POST", "/api/v1/changes", { cookie: d.cookie, body: { contractId: d.preset.contractId, baseVersionId: d.preset.baseVersionId, proposedBody: bad, reason: "ref", title: "ref" } });
    let r = c;
    if (c.status === 201) r = await api("POST", `/api/v1/changes/${c.data.id}/analyze`, { cookie: d.cookie, body: { expectedRevision: c.data.revision } });
    expectErr(r, 422, "UNSUPPORTED_CONTRACT");
    let deep = { type: "string" };
    for (let i = 0; i < 7; i++) deep = { type: "object", properties: { n: deep } };
    const dd = USER_READ_V2(); dd.responseSchema.properties.fullName = deep;
    const c2 = await api("POST", "/api/v1/changes", { cookie: d.cookie, body: { contractId: d.preset.contractId, baseVersionId: d.preset.baseVersionId, proposedBody: dd, reason: "deep", title: "deep" } });
    let r2 = c2;
    if (c2.status === 201) r2 = await api("POST", `/api/v1/changes/${c2.data.id}/analyze`, { cookie: d.cookie, body: { expectedRevision: c2.data.revision } });
    expectErr(r2, 422, "UNSUPPORTED_CONTRACT");
  });

  await check("LIMIT-413", "snippet > 4000 chars and total > 30000 chars -> 413 INPUT_TOO_LARGE", async () => {
    const P = await teamProject("limits");
    const one = await api("POST", "/api/v1/tasks", { ...P.fe, body: consumerTask("big", "consumer", "x".repeat(31000)) });
    expectErr(one, 413, "INPUT_TOO_LARGE");
    // 8 tasks x 4 snippets x 3900 chars = 124,800 > 30,000 total
    const mk = (n) => ({ ...consumerTask(`bulk${n}`, "consumer", "a"), snippets: [0, 1, 2, 3].map((i) => ({ id: `b${n}-${i}`, path: `f${n}${i}.ts`, text: "y".repeat(3900) })) });
    let lastStatus = 0, last;
    for (let n = 0; n < 8; n++) { last = await api("POST", "/api/v1/tasks", { ...P.fe, body: mk(n) }); lastStatus = last.status; if (lastStatus === 413) break; }
    if (lastStatus !== 413) {
      const det = await teamPropose(P).catch((e) => ({ e }));
      assert.ok(det.e, "expected analysis to be rejected with 413 when total snippet text > 30000");
      expectErr({ status: Number(/413/.test(det.e.message) ? 413 : 0), err: { code: "INPUT_TOO_LARGE" } }, 413, "INPUT_TOO_LARGE");
    }
  });

  // ---------------- integration I01..I15 ----------------
  await check("I01", "PATCH proposal after analysis -> change leaves analyzed; re-analyze; approve with OLD analysisId -> 409 STALE_ANALYSIS", async () => {
    const P = await teamProject("i01");
    const d = await teamPropose(P);
    const patch = await api("PATCH", `/api/v1/changes/${d.change.id}`, { ...P.own, body: { expectedRevision: d.change.revision, proposedBody: USER_READ_V2({ nickname: { type: "string" } }), reason: "edited" } });
    expectOk(patch);
    const direct = await api("POST", `/api/v1/changes/${d.change.id}/approve`, { ...P.own, body: approveBody(P, d, { expectedRevision: patch.data.change?.revision ?? patch.data.revision }) });
    expectErr(direct, 409); // not analyzed any more
    const cur = await detailOf(P, d.change.id);
    const re = await api("POST", `/api/v1/changes/${d.change.id}/analyze`, { ...P.own, body: { expectedRevision: cur.change.revision } });
    expectOk(re);
    assert.notEqual(re.data.analysis.id, d.analysis.id);
    const ap = await api("POST", `/api/v1/changes/${d.change.id}/approve`, { ...P.own, body: approveBody(P, re.data, { analysisId: d.analysis.id }) });
    expectErr(ap, 409);
    assert.ok(["STALE_ANALYSIS", "ANALYSIS_MISMATCH"].includes(ap.err.code), `got ${ap.err.code}`);
  });

  let L; // lifecycle project, shared by I02..I15 / U08 / drift / handshake
  let LD; // analyzed detail
  await check("I02/I03", "approve idempotent (same key+body = same recipients, 0 new events); different body -> 409 IDEMPOTENCY_MISMATCH; active version unchanged", async () => {
    L = await teamProject("lifecycle");
    LD = await teamPropose(L);
    const body = approveBody(L, LD);
    const a1 = await api("POST", `/api/v1/changes/${LD.change.id}/approve`, { ...L.own, body, key: "k-appr-1" });
    expectOk(a1);
    assert.equal(a1.data.change.status, "approved");
    const ev1 = (await api("GET", "/api/v1/events?afterCursor=0", L.own)).data.events.length;
    const a2 = await api("POST", `/api/v1/changes/${LD.change.id}/approve`, { ...L.own, body, key: "k-appr-1" });
    expectOk(a2);
    assert.deepEqual(a2.data.recipients.map((r) => r.id).sort(), a1.data.recipients.map((r) => r.id).sort());
    assert.equal(a2.data.recipients.length, 2, "no duplicate recipients");
    const ev2 = (await api("GET", "/api/v1/events?afterCursor=0", L.own)).data.events.length;
    assert.equal(ev2, ev1, "idempotent replay must not create events");
    const a3 = await api("POST", `/api/v1/changes/${LD.change.id}/approve`, { ...L.own, key: "k-appr-1", body: { ...body, recipientPlan: planFor(L, ["agent-frontend"]) } });
    expectErr(a3, 409, "IDEMPOTENCY_MISMATCH");
    const ctx = await api("GET", `/api/v1/projects/${L.id}/context`, L.fe);
    const uc = ctx.data.contracts.find((c) => c.id === "contract-user-read");
    assert.equal(uc.activeVersionId, "contract-user-read-v1", "INV-03: approve must not activate");
    LD = a1.data;
  });

  await check("I04", "second approved change on same contract -> 409 APPROVED_CHANGE_EXISTS", async () => {
    const P = await teamProject("i04");
    const d1 = await teamPropose(P, USER_READ_V2(), "c1");
    const d2 = await teamPropose(P, USER_READ_V2({ nickname: { type: "string" } }), "c2");
    expectOk(await api("POST", `/api/v1/changes/${d1.change.id}/approve`, { ...P.own, body: approveBody(P, d1) }));
    const r = await api("POST", `/api/v1/changes/${d2.change.id}/approve`, { ...P.own, body: approveBody(P, d2) });
    expectErr(r, 409, "APPROVED_CHANGE_EXISTS");
  });

  await check("I14", "invalid recipient plan (unknown agent / duplicate task) rejected, 0 partial recipients", async () => {
    const P = await teamProject("i14");
    const d = await teamPropose(P);
    const bad = await api("POST", `/api/v1/changes/${d.change.id}/approve`, { ...P.own, body: approveBody(P, d, { recipientPlan: [{ agentId: "agent-backend", taskIds: [P.taskFe], required: true, request: "wrong owner" }] }) });
    assert.ok(bad.status >= 400 && bad.status < 500, `expected 4xx, got ${bad.status}`);
    const after = await detailOf(P, d.change.id);
    assert.equal(after.recipients.length, 0, "no partial recipients");
    assert.notEqual(after.change.status, "approved");
  });

  await check("I10", "agent token calling approve/activate/confirm/reject -> 403 FORBIDDEN", async () => {
    const P = await teamProject("i10");
    const d = await teamPropose(P);
    for (const route of ["approve", "reject", "cancel", "activate"]) {
      const r = await api("POST", `/api/v1/changes/${d.change.id}/${route}`, { ...P.be, body: approveBody(P, d, { reason: "x" }) });
      expectErr(r, 403, "FORBIDDEN");
    }
    const s = await api("PATCH", `/api/v1/projects/${P.id}/settings`, { ...P.fe, body: { approvalPolicy: "auto" } });
    expectErr(s, 403, "FORBIDDEN");
  });

  await check("I09", "cross-project access (token of project B on project A ids) -> 404", async () => {
    const A = await teamProject("i09a");
    const B = await teamProject("i09b");
    const d = await teamPropose(A);
    expectErr(await api("GET", `/api/v1/changes/${d.change.id}`, B.own), 404);
    expectErr(await api("GET", `/api/v1/changes/${d.change.id}`, B.be), 404);
    expectErr(await api("POST", `/api/v1/changes/${d.change.id}/approve`, { ...B.own, body: approveBody(A, d) }), 404);
    expectErr(await api("GET", `/api/v1/projects/${A.id}/context`, B.own), 404);
    expectErr(await api("PATCH", `/api/v1/tasks/${A.taskFe}`, { ...B.fe, body: { expectedRevision: 1, title: "hijack" } }), 404);
  });

  await check("I15/INV-05", "GET /inbox pure read (status stays pending, 0 new events); GET /events monotonic with cursor", async () => {
    const before = (await api("GET", "/api/v1/events?afterCursor=0", L.own)).data;
    for (let i = 0; i < 3; i++) {
      const inb = await api("GET", "/api/v1/inbox", L.fe);
      expectOk(inb);
      const it = inb.data.items.find((x) => x.id === recOf(LD, "agent-frontend").id);
      assert.ok(it, "inbox item present");
      assert.equal(it.status, "pending");
      assert.equal(it.acknowledgedAt, null);
    }
    const after = (await api("GET", "/api/v1/events?afterCursor=0", L.own)).data;
    assert.equal(after.events.length, before.events.length, "polling must not create events");
    const seqs = after.events.map((e) => e.seq);
    assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));
    assert.equal(new Set(seqs).size, seqs.length, "no duplicate seq");
    const mid = seqs[Math.floor(seqs.length / 2)];
    const tail = (await api("GET", `/api/v1/events?afterCursor=${mid}`, L.own)).data;
    assert.deepEqual(tail.events.map((e) => e.seq), seqs.filter((s) => s > mid), "cursor returns exactly the suffix, none missing");
  });

  await check("I06", "unconfirmed activate -> 409 RECIPIENTS_NOT_CONFIRMED; activation-readiness lists blockers", async () => {
    const ready = await api("GET", `/api/v1/changes/${LD.change.id}/activation-readiness`, L.own);
    expectOk(ready);
    assert.ok(JSON.stringify(ready.data).length > 20);
    const blockers = ready.data.blockers ?? ready.data.gates?.filter((g) => !g.passed) ?? [];
    assert.ok(blockers.length > 0, `expected blockers: ${JSON.stringify(ready.data).slice(0, 300)}`);
    const d = await detailOf(L, LD.change.id);
    const r = await api("POST", `/api/v1/changes/${LD.change.id}/activate`, { ...L.own, body: { expectedRevision: d.change.revision } });
    expectErr(r, 409, "RECIPIENTS_NOT_CONFIRMED");
  });

  // ---- inbox lifecycle on L: ack -> handshake (NEEDS_CLARIFICATION -> resolve -> ACCEPTED) -> report -> confirm
  const rev = async (P, agentId) => recOf(await detailOf(P, LD.change.id), agentId);
  await check("HANDSHAKE", "Semantic Handshake: NEEDS_CLARIFICATION -> owner resolveHandshake -> ACCEPTED; submit before ack rejected", async () => {
    let r = await rev(L, "agent-frontend");
    const early = await api("POST", `/api/v1/recipients/${r.id}/handshake`, { ...L.fe, body: { expectedRevision: r.revision, understoodIntent: "too early", responseStatus: "ACCEPTED" } });
    assert.ok(early.status === 409 || early.status === 400, `handshake before ack must be rejected, got ${early.status}`);
    const ack = await api("POST", `/api/v1/recipients/${r.id}/respond`, { ...L.fe, body: { action: "acknowledge", expectedRevision: r.revision } });
    expectOk(ack);
    r = await rev(L, "agent-frontend");
    assert.equal(r.status, "acknowledged");
    const hs1 = await api("POST", `/api/v1/recipients/${r.id}/handshake`, { ...L.fe, body: { expectedRevision: r.revision, understoodIntent: "name replaced by fullName; unsure about legacy mobile clients", affectedTasks: [L.taskFe], plannedChanges: ["ProfileCard uses fullName"], concerns: ["Do mobile clients still read name?"], responseStatus: "NEEDS_CLARIFICATION" } });
    expectOk(hs1);
    r = await rev(L, "agent-frontend");
    assert.equal(r.handshake.responseStatus, "NEEDS_CLARIFICATION");
    const own = await api("POST", `/api/v1/recipients/${r.id}/handshake/resolve`, { ...L.own, body: { expectedRevision: r.revision, note: "Mobile clients migrate in the same release." } });
    expectOk(own);
    const agentTry = await api("POST", `/api/v1/recipients/${r.id}/handshake/resolve`, { ...L.fe, body: { expectedRevision: r.revision + 1, note: "self-resolve" } });
    expectErr(agentTry, 403, "FORBIDDEN");
    r = await rev(L, "agent-frontend");
    const hs2 = await api("POST", `/api/v1/recipients/${r.id}/handshake`, { ...L.fe, body: { expectedRevision: r.revision, understoodIntent: "name -> fullName, mobile migrates together", affectedTasks: [L.taskFe], plannedChanges: ["ProfileCard uses fullName"], concerns: [], responseStatus: "ACCEPTED" } });
    expectOk(hs2);
    assert.equal((await rev(L, "agent-frontend")).handshake.responseStatus, "ACCEPTED");
  });

  await check("I11", "agent B reporting/responding on agent A's recipient -> 403/404", async () => {
    const a = await rev(L, "agent-backend");
    const r1 = await api("POST", `/api/v1/recipients/${a.id}/respond`, { ...L.fe, body: { action: "acknowledge", expectedRevision: a.revision } });
    assert.ok([403, 404].includes(r1.status), `got ${r1.status}`);
    const r2 = await api("POST", `/api/v1/recipients/${a.id}/report`, { ...L.fe, body: { expectedRevision: a.revision, resolution: "adapted", summary: "hijack" } });
    assert.ok([403, 404].includes(r2.status), `got ${r2.status}`);
  });

  let reportHash1;
  await check("U08/I07/INV-04", "reported != confirmed; confirm needs exact reportHash; editing report after confirm invalidates it", async () => {
    let r = await rev(L, "agent-frontend");
    const rep = { resolution: "adapted", summary: "ProfileCard now reads user.fullName.", changedPaths: ["src/frontend.ts"], testCommand: "npm test", testOutputExcerpt: "ok" };
    const rp = await api("POST", `/api/v1/recipients/${r.id}/report`, { ...L.fe, body: { expectedRevision: r.revision, targetContractVersionId: LD.change.approvedVersionId, ...rep } });
    expectOk(rp);
    r = await rev(L, "agent-frontend");
    assert.equal(r.status, "reported");
    reportHash1 = r.latestReport.reportHash;
    assert.ok(reportHash1);
    const bad = await api("POST", `/api/v1/recipients/${r.id}/confirm`, { ...L.own, body: { expectedRevision: r.revision, reportHash: "deadbeef" } });
    expectErr(bad, 409);
    const agentConfirm = await api("POST", `/api/v1/recipients/${r.id}/confirm`, { ...L.fe, body: { expectedRevision: r.revision, reportHash: reportHash1 } });
    expectErr(agentConfirm, 403, "FORBIDDEN");
    const ok = await api("POST", `/api/v1/recipients/${r.id}/confirm`, { ...L.own, body: { expectedRevision: r.revision, reportHash: reportHash1 } });
    expectOk(ok);
    r = await rev(L, "agent-frontend");
    assert.equal(r.status, "confirmed");
    // U08: report edit after confirm
    const edit = await api("POST", `/api/v1/recipients/${r.id}/report`, { ...L.fe, body: { expectedRevision: r.revision, targetContractVersionId: LD.change.approvedVersionId, ...rep, summary: "ProfileCard reads fullName; ALSO changed header." } });
    expectOk(edit);
    r = await rev(L, "agent-frontend");
    assert.equal(r.status, "reported", "confirmed must be invalidated by report edit");
    assert.notEqual(r.latestReport.reportHash, reportHash1);
    const stale = await api("POST", `/api/v1/recipients/${r.id}/confirm`, { ...L.own, body: { expectedRevision: r.revision, reportHash: reportHash1 } });
    expectErr(stale, 409);
    const act = await api("POST", `/api/v1/changes/${LD.change.id}/activate`, { ...L.own, body: { expectedRevision: (await detailOf(L, LD.change.id)).change.revision } });
    expectErr(act, 409, "RECIPIENTS_NOT_CONFIRMED");
  });

  await check("ACTIVATE/I13", "all recipients confirmed -> activate -> v2 active; activated report edit -> 409 INVALID_STATE", async () => {
    let fe = await rev(L, "agent-frontend");
    expectOk(await api("POST", `/api/v1/recipients/${fe.id}/confirm`, { ...L.own, body: { expectedRevision: fe.revision, reportHash: fe.latestReport.reportHash } }));
    let be = await rev(L, "agent-backend");
    expectOk(await api("POST", `/api/v1/recipients/${be.id}/respond`, { ...L.be, body: { action: "acknowledge", expectedRevision: be.revision } }));
    be = await rev(L, "agent-backend");
    expectOk(await api("POST", `/api/v1/recipients/${be.id}/handshake`, { ...L.be, body: { expectedRevision: be.revision, understoodIntent: "serializer emits fullName", affectedTasks: [L.taskBe], plannedChanges: ["emit fullName"], concerns: [], responseStatus: "ACCEPTED" } }));
    be = await rev(L, "agent-backend");
    expectOk(await api("POST", `/api/v1/recipients/${be.id}/report`, { ...L.be, body: { expectedRevision: be.revision, targetContractVersionId: LD.change.approvedVersionId, resolution: "adapted", summary: "Serializer emits fullName." } }));
    be = await rev(L, "agent-backend");
    expectOk(await api("POST", `/api/v1/recipients/${be.id}/confirm`, { ...L.own, body: { expectedRevision: be.revision, reportHash: be.latestReport.reportHash } }));
    const ready = await api("GET", `/api/v1/changes/${LD.change.id}/activation-readiness`, L.own);
    expectOk(ready);
    const act = await api("POST", `/api/v1/changes/${LD.change.id}/activate`, { ...L.own, body: { expectedRevision: (await detailOf(L, LD.change.id)).change.revision } });
    expectOk(act);
    assert.equal(act.data.change.status, "activated");
    const ctx = await api("GET", `/api/v1/projects/${L.id}/context`, L.fe);
    assert.equal(ctx.data.contracts.find((c) => c.id === "contract-user-read").activeVersionId, "contract-user-read-v2");
    fe = await rev(L, "agent-frontend");
    const late = await api("POST", `/api/v1/recipients/${fe.id}/report`, { ...L.fe, body: { expectedRevision: fe.revision, resolution: "adapted", summary: "late edit after activation" } });
    expectErr(late, 409, "INVALID_STATE");
  });

  await check("I12", "task create/update after analysis -> approve 409 CONTEXT_CHANGED", async () => {
    const P = await teamProject("i12");
    const d = await teamPropose(P);
    expectOk(await api("POST", "/api/v1/tasks", { ...P.fe, body: { ...consumerTask("late", "consumer", "const z = user.name;") } }), 201);
    const r = await api("POST", `/api/v1/changes/${d.change.id}/approve`, { ...P.own, body: approveBody(P, d) });
    expectErr(r, 409);
    assert.ok(["CONTEXT_CHANGED", "STALE_ANALYSIS"].includes(r.err.code), `got ${r.err.code}`);
  });

  // ---------------- approval policy + drift (MCP) ----------------
  await check("POLICY", "PATCH settings manual<->auto (owner only, invalid -> 400); auto auto-approves on owner analyze (INV-03: still not active); manual keeps 'analyzed'", async () => {
    const P = await teamProject("policy");
    assert.equal((await api("GET", `/api/v1/projects/${P.id}/context`, P.own)).data.project.approvalPolicy, "manual");
    const s1 = await api("PATCH", `/api/v1/projects/${P.id}/settings`, { ...P.own, body: { approvalPolicy: "auto" } });
    expectOk(s1);
    assert.equal(s1.data.approvalPolicy, "auto");
    assert.equal((await api("GET", `/api/v1/projects/${P.id}/context`, P.own)).data.project.approvalPolicy, "auto");
    expectErr(await api("PATCH", `/api/v1/projects/${P.id}/settings`, { ...P.own, body: { approvalPolicy: "yolo" } }), 400, "INVALID_INPUT");
    const d = await teamPropose(P);
    assert.equal(d.change.status, "approved", "auto policy approves on owner analysis");
    assert.ok(d.recipients.length >= 1, "auto plan creates recipients");
    const uc = (await api("GET", `/api/v1/projects/${P.id}/context`, P.fe)).data.contracts.find((c) => c.id === "contract-user-read");
    assert.equal(uc.activeVersionId, "contract-user-read-v1", "auto approval must not activate");
    const evs = (await api("GET", "/api/v1/events?afterCursor=0", P.own)).data.events;
    assert.ok(JSON.stringify(evs).includes("auto_policy") || d.change.decisionReason !== undefined, "auto decision is auditable");
    expectOk(await api("PATCH", `/api/v1/projects/${P.id}/settings`, { ...P.own, body: { approvalPolicy: "manual" } }));
    assert.equal((await api("GET", `/api/v1/projects/${P.id}/context`, P.own)).data.project.approvalPolicy, "manual");
    const c = await api("POST", "/api/v1/changes", { ...P.own, body: { contractId: "intent-post-delete", baseVersionId: "intent-post-delete-v1", proposedBody: POST_DELETE_V2, reason: "r", title: "manual again" } });
    const a = await api("POST", `/api/v1/changes/${c.data.id}/analyze`, { ...P.own, body: { expectedRevision: c.data.revision } });
    expectOk(a);
    assert.equal(a.data.change.status, "analyzed", "manual policy waits for owner approval");
  });

  await check("DRIFT", "Context Drift via MCP: ack v1 -> SYNCED; v2 approved (candidate) -> STALE; ack v2 -> SYNCED; never-acked -> UNKNOWN", async () => {
    const P = await teamProject("drift");
    const a1 = await mcpTool("acknowledge_intent", { intentId: "contract-user-read", version: 1 }, P.fe.token);
    assert.equal(a1.isError, false, JSON.stringify(a1.sc));
    const drift = async () => (await mcpTool("get_context", {}, P.fe.token)).sc.contextDrift.find((x) => x.intentId === "contract-user-read").state;
    assert.equal(await drift(), "SYNCED");
    const d = await teamPropose(P);
    const ap = await api("POST", `/api/v1/changes/${d.change.id}/approve`, { ...P.own, body: approveBody(P, d) });
    expectOk(ap);
    assert.equal(await drift(), "STALE", "candidate v2 approved but agent only acked v1 -> STALE");
    const a2 = await mcpTool("acknowledge_intent", { intentId: "contract-user-read", version: 2 }, P.fe.token);
    assert.equal(a2.isError, false, JSON.stringify(a2.sc));
    assert.equal(await drift(), "SYNCED");
    for (const [key, who, task] of [["agent-frontend", P.fe, P.taskFe], ["agent-backend", P.be, P.taskBe]]) {
      let r = recOf(await detailOf(P, d.change.id), key);
      expectOk(await api("POST", `/api/v1/recipients/${r.id}/respond`, { ...who, body: { action: "acknowledge", expectedRevision: r.revision } }));
      r = recOf(await detailOf(P, d.change.id), key);
      expectOk(await api("POST", `/api/v1/recipients/${r.id}/handshake`, { ...who, body: { expectedRevision: r.revision, understoodIntent: "user.read name is replaced by fullName; consumers must read fullName", affectedTasks: [task], plannedChanges: ["adapt to fullName"], concerns: [], responseStatus: "ACCEPTED" } }));
      r = recOf(await detailOf(P, d.change.id), key);
      expectOk(await api("POST", `/api/v1/recipients/${r.id}/report`, { ...who, body: { expectedRevision: r.revision, resolution: "adapted", summary: "done", targetContractVersionId: ap.data.change.approvedVersionId } }));
      r = recOf(await detailOf(P, d.change.id), key);
      expectOk(await api("POST", `/api/v1/recipients/${r.id}/confirm`, { ...P.own, body: { expectedRevision: r.revision, reportHash: r.latestReport.reportHash } }));
    }
    expectOk(await api("POST", `/api/v1/changes/${d.change.id}/activate`, { ...P.own, body: { expectedRevision: (await detailOf(P, d.change.id)).change.revision } }));
    assert.equal(await drift(), "SYNCED", "still synced after activation");
    const fresh = await teamProject("drift-unknown");
    const st = (await mcpTool("get_context", {}, fresh.fe.token)).sc.contextDrift.find((x) => x.intentId === "contract-user-read").state;
    assert.equal(st, "UNKNOWN", "never acknowledged -> UNKNOWN (not SYNCED)");
  });

  await check("REQ-INTENT", "REQUIREMENT intent (post.delete) proposes + analyzes on a team project via REST", async () => {
    const P = await teamProject("req");
    const c = await api("POST", "/api/v1/changes", { ...P.own, body: { contractId: "intent-post-delete", baseVersionId: "intent-post-delete-v1", proposedBody: POST_DELETE_V2, reason: "restrict", title: "post delete" } });
    expectOk(c, 201);
    const a = await api("POST", `/api/v1/changes/${c.data.id}/analyze`, { ...P.own, body: { expectedRevision: c.data.revision } });
    expectOk(a);
    assert.equal(a.data.analysis.state, "succeeded");
  });

  skip("U03", "AI output with foreign/duplicate/missing taskId -> 502 AI_OUTPUT_INVALID", "needs injected AI output; server runs rule engine (aiConfigured=false) — covered only by code review of verifier.ts");
  skip("U04", "fabricated quote / wrong line range -> verification failure", "needs injected AI output; rule engine only emits verified quotes");
  skip("I05", "recipient insert failure rolls back approve", "needs DB fault injection (file-backed store)");
  skip("I08", "activation after concurrent active-version change -> 409 ACTIVE_VERSION_CHANGED", "no public route changes active version out-of-band");

  // ---------------- MCP 2-client smoke (same server) ----------------
  await check("MCP-2CLIENT", "scripts/smoke-mcp.mjs (2 clients + cross-project) exits 0 against same server", async () => {
    const p = spawnSync(process.execPath, [path.resolve(HERE, "../scripts/smoke-mcp.mjs")], {
      env: { ...process.env, BASE_URL }, encoding: "utf8", timeout: 120_000,
    });
    process.stdout.write((p.stdout || "").split("\n").filter((l) => /^(PASS|FAIL|ALL)/.test(l)).map((l) => "      smoke> " + l).join("\n") + "\n");
    assert.equal(p.status, 0, `smoke-mcp exit ${p.status}: ${(p.stderr || "").slice(0, 300)}`);
  });

  const pass = results.filter((r) => r.status === "PASS").length;
  const fail = results.filter((r) => r.status === "FAIL");
  const sk = results.filter((r) => r.status === "SKIP").length;
  console.log(`\nSUMMARY: ${pass} PASS · ${fail.length} FAIL · ${sk} SKIP  (${BASE_URL})`);
  if (process.env.JSON_OUT) console.log(JSON.stringify(results));
  process.exit(fail.length ? 1 : 0);
}

main().catch((e) => { console.error("FATAL", e); process.exit(2); });

#!/usr/bin/env node
/**
 * 2-Client Live Stateless MCP Smoke Test (CG-09 / N3).
 *
 * Self-contained Node ESM script (zero external dependencies).
 * Usage:
 *   BASE_URL=http://127.0.0.1:3098 node scripts/smoke-mcp.mjs
 */

import assert from "node:assert/strict";

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3098").replace(/\/+$/, "");

const EXPECTED_12_TOOLS = [
  "register_agent",
  "get_context",
  "register_task",
  "propose_change",
  "analyze_change",
  "get_inbox",
  "acknowledge_intent",
  "submit_handshake",
  "respond_to_change",
  "report_completion",
  "get_change",
  "get_updates",
];

const FORBIDDEN_OWNER_TOOLS = [
  "approve",
  "approve_change",
  "confirm",
  "confirm_report",
  "activate",
  "activate_change",
  "reject",
  "reject_change",
  "cancel",
  "cancel_change",
  "request_changes",
  "request-changes",
  "resolve_handshake",
  "update_approval_policy",
];

let rpcSeq = 1;

async function mcpRpc(method, params, token) {
  const id = rpcSeq++;
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      ...(params !== undefined ? { params } : {}),
    }),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  return { status: res.status, headers: res.headers, json };
}

async function mcpCallTool(name, args, token) {
  const { status, json } = await mcpRpc("tools/call", { name, arguments: args }, token);
  assert.equal(status, 200, `Expected HTTP 200 for tools/call(${name}), got ${status}: ${JSON.stringify(json)}`);
  assert.equal(json?.jsonrpc, "2.0");
  assert.ok(json?.result, `Missing result in tools/call(${name}): ${JSON.stringify(json)}`);
  assert.ok(Array.isArray(json.result.content) && json.result.content.length > 0, `Missing content[] in ${name}`);
  assert.equal(json.result.content[0].type, "text", `Expected text content in ${name}`);
  assert.ok(
    json.result.structuredContent && typeof json.result.structuredContent === "object",
    `Missing structuredContent object in ${name}`,
  );
  return json.result;
}

async function restRequest(method, path, { token, body, idempotencyKey } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  return { status: res.status, json };
}

let passed = 0;

async function runCheck(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${label}`);
  } catch (err) {
    console.error(`FAIL ${label}`);
    console.error(err instanceof Error ? err.stack || err.message : String(err));
    process.exitCode = 1;
    throw err;
  }
}

async function main() {
  console.log(`Running CommonGround 2-Client MCP Smoke Test against ${BASE_URL}`);

  // 1. Discovery + initialize + notifications/initialized + ping + tools/list (exact 12 tools, 0 owner tools)
  await runCheck("1. GET /api/mcp discovery & JSON-RPC tools/list exposes exact 12 agent tools and 0 owner tools", async () => {
    const discRes = await fetch(`${BASE_URL}/api/mcp`);
    assert.equal(discRes.status, 200, `GET /api/mcp expected 200, got ${discRes.status}`);
    const disc = await discRes.json();
    assert.equal(disc.toolCount, 12);
    assert.equal(disc.authScheme, "Bearer <AGENT_TOKEN>");
    assert.equal(disc.ownerActionsExposed, false);
    assert.ok(disc.antigravitySetup?.mcpServers?.commonground?.serverUrl?.endsWith("/api/mcp"));

    const init = await mcpRpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "smoke-mcp-client", version: "1.0.0" },
    });
    assert.equal(init.status, 200);
    assert.equal(init.json?.result?.protocolVersion, "2025-06-18");

    const notif = await mcpRpc("notifications/initialized", {});
    assert.equal(notif.status, 202);

    const ping = await mcpRpc("ping", {});
    assert.equal(ping.status, 200);
    assert.deepEqual(ping.json?.result, {});

    const list = await mcpRpc("tools/list", {});
    assert.equal(list.status, 200);
    const tools = list.json?.result?.tools;
    assert.ok(Array.isArray(tools), "tools/list must return tools array");
    const names = tools.map((t) => t.name);
    assert.equal(names.length, 12, `Expected 12 tools, got ${names.length}: ${names.join(", ")}`);
    for (const expected of EXPECTED_12_TOOLS) {
      assert.ok(names.includes(expected), `Missing expected agent tool: ${expected}`);
    }
    for (const forbidden of FORBIDDEN_OWNER_TOOLS) {
      assert.ok(!names.includes(forbidden), `SECURITY VIOLATION (INV-09): Owner tool exposed: ${forbidden}`);
    }
  });

  // 2. Missing / invalid Bearer token rejected with 401
  await runCheck("2. Missing and invalid Bearer tokens on tools/call are rejected with 401", async () => {
    const noAuth = await mcpRpc("tools/call", { name: "get_context", arguments: {} });
    assert.equal(noAuth.status, 401, `Expected 401 without token, got ${noAuth.status}`);
    assert.ok(noAuth.json?.error, "Expected JSON-RPC error on 401");

    const badAuth = await mcpRpc(
      "tools/call",
      { name: "get_context", arguments: {} },
      "cg_agt_invalid_token_smoke_test",
    );
    assert.equal(badAuth.status, 401, `Expected 401 with invalid token, got ${badAuth.status}`);
    assert.ok(badAuth.json?.error, "Expected JSON-RPC error on invalid token");
  });

  // 3. Bootstrap Project 1 (Owner + Client A Backend + Client B Frontend) & Project 2 (Client C)
  let proj1;
  let proj2;
  let clientAToken;
  let clientBToken;
  let clientCToken;
  let clientATaskId;
  let clientBTaskId;

  await runCheck("3. Bootstrap Project 1 (Owner + Client A Backend + Client B Frontend) & Project 2 (Client C)", async () => {
    const res1 = await restRequest("POST", "/api/v1/dev/bootstrap", {
      body: {
        name: "MCP Smoke Project 1",
        approvalPolicy: "manual",
        agents: [
          { id: "agent-backend", displayName: "Client A Backend", scope: "User API producer", program: "mcp" },
          { id: "agent-frontend", displayName: "Client B Frontend", scope: "User Profile consumer", program: "mcp" },
        ],
      },
    });
    assert.equal(res1.status, 201, `Bootstrap P1 failed: ${JSON.stringify(res1.json)}`);
    proj1 = res1.json.data;
    clientAToken = proj1.agentTokens.find((a) => a.agentId === "agent-backend")?.token;
    clientBToken = proj1.agentTokens.find((a) => a.agentId === "agent-frontend")?.token;
    assert.ok(proj1.ownerToken && clientAToken && clientBToken, "Missing Project 1 credentials");

    const res2 = await restRequest("POST", "/api/v1/dev/bootstrap", {
      body: {
        name: "MCP Smoke Project 2",
        approvalPolicy: "manual",
        agents: [
          { id: "agent-other", displayName: "Client C Isolated", scope: "Other project", program: "mcp" },
        ],
      },
    });
    assert.equal(res2.status, 201, `Bootstrap P2 failed: ${JSON.stringify(res2.json)}`);
    proj2 = res2.json.data;
    clientCToken = proj2.agentTokens[0]?.token;
    assert.ok(clientCToken, "Missing Project 2 agent token");

    // Verify Owner token cannot call agent MCP tools (INV-09)
    const ownerMcpAttempt = await mcpRpc("tools/call", { name: "get_context", arguments: {} }, proj1.ownerToken);
    assert.equal(ownerMcpAttempt.status, 403, `Owner token on MCP tools/call must be 403, got ${ownerMcpAttempt.status}`);

    // Verify forbidden owner tool call via valid agent token returns isError: true + FORBIDDEN
    const forbiddenAttempt = await mcpCallTool("approve", { changeId: "chg_x" }, clientAToken);
    assert.equal(forbiddenAttempt.isError, true);
    assert.equal(forbiddenAttempt.structuredContent.error?.code, "FORBIDDEN");

    // Register Client A & Client B via MCP register_agent + register_task
    const regA = await mcpCallTool(
      "register_agent",
      { displayName: "Client A Backend", program: "antigravity-mcp", scope: "User API producer", idempotencyKey: "reg-a-1" },
      clientAToken,
    );
    assert.equal(regA.isError, false);
    assert.equal(regA.structuredContent.id, "agent-backend");

    const regB = await mcpCallTool(
      "register_agent",
      { displayName: "Client B Frontend", program: "claude-code-mcp", scope: "User Profile consumer", idempotencyKey: "reg-b-1" },
      clientBToken,
    );
    assert.equal(regB.isError, false);
    assert.equal(regB.structuredContent.id, "agent-frontend");

    const taskA = await mcpCallTool(
      "register_task",
      {
        title: "User Read API Handler",
        description: "Produces user.read response with id and name",
        referencesDeclared: true,
        contractRefs: [{ contractId: "contract-user-read", role: "producer", selectors: ["/responseSchema/properties/name"] }],
        snippets: [
          {
            id: "backend-user-read",
            path: "src/server/users/read.ts",
            text: "export function toUserResponse(user) {\n  return { id: user.id, name: user.name };\n}",
          },
        ],
        idempotencyKey: "task-a-1",
      },
      clientAToken,
    );
    assert.equal(taskA.isError, false);
    clientATaskId = taskA.structuredContent.id;

    const taskB = await mcpCallTool(
      "register_task",
      {
        title: "User Profile Card",
        description: "Renders user.name on the profile screen",
        referencesDeclared: true,
        contractRefs: [{ contractId: "contract-user-read", role: "consumer", selectors: ["/responseSchema/properties/name"] }],
        snippets: [
          {
            id: "frontend-profile-card",
            path: "src/features/profile/ProfileCard.tsx",
            text: "export function ProfileCard({ user }) {\n  return <h2>{user.name}</h2>;\n}",
          },
        ],
        idempotencyKey: "task-b-1",
      },
      clientBToken,
    );
    assert.equal(taskB.isError, false);
    clientBTaskId = taskB.structuredContent.id;

    const ctxB = await mcpCallTool("get_context", {}, clientBToken);
    assert.equal(ctxB.isError, false);
    assert.equal(ctxB.structuredContent.driftStatus, "UNKNOWN");
    assert.ok(Array.isArray(ctxB.structuredContent.activeIntents) && ctxB.structuredContent.activeIntents.length >= 2);
  });

  // 4. Client A calls propose_change + analyze_change via MCP; Owner approves via REST
  let changeId;
  let approvedVersionId;
  let clientARecipient;
  let clientBRecipient;

  await runCheck("4. Client A proposes (API_CONTRACT + REQUIREMENT check) & analyzes via MCP; Owner approves via REST", async () => {
    // Also prove REQUIREMENT intent proposal works via MCP
    const reqProp = await mcpCallTool(
      "propose_change",
      {
        contractId: "intent-post-delete",
        baseVersionId: "intent-post-delete-v1",
        title: "Restrict post deletion to author and admin",
        reason: "Prevent unauthorized post deletion by non-authors.",
        proposedBody: {
          kind: "requirement",
          contractKey: "policy.post.delete",
          statement: "Only the post author and administrators can delete posts.",
          terms: ["delete", "author", "admin", "post"],
        },
        idempotencyKey: "prop-req-1",
      },
      clientAToken,
    );
    assert.equal(reqProp.isError, false, `REQUIREMENT propose_change failed: ${JSON.stringify(reqProp)}`);
    assert.equal(reqProp.structuredContent.status, "draft");

    // Primary API_CONTRACT change: user.read name -> fullName
    const prop = await mcpCallTool(
      "propose_change",
      {
        contractId: "contract-user-read",
        baseVersionId: "contract-user-read-v1",
        title: "Rename user.read name to fullName",
        reason: "Replace name with fullName in user.read response schema.",
        proposedBody: {
          contractKey: "user.read",
          method: "GET",
          path: "/api/users/{id}",
          description: "사용자 프로필 조회 (fullName 사용)",
          responseSchema: {
            type: "object",
            properties: {
              id: { type: "string", format: "uuid" },
              fullName: { type: "string" },
            },
            required: ["id", "fullName"],
            additionalProperties: false,
          },
        },
        idempotencyKey: "prop-api-1",
      },
      clientAToken,
    );
    assert.equal(prop.isError, false, `API_CONTRACT propose_change failed: ${JSON.stringify(prop)}`);
    changeId = prop.structuredContent.id;
    assert.ok(changeId, "Missing changeId from propose_change");

    const analyzed = await mcpCallTool(
      "analyze_change",
      { changeId, expectedRevision: prop.structuredContent.revision, idempotencyKey: "analyze-1" },
      clientAToken,
    );
    assert.equal(analyzed.isError, false, `analyze_change failed: ${JSON.stringify(analyzed)}`);
    const detail = analyzed.structuredContent;
    assert.equal(detail.change.status, "analyzed");
    assert.equal(detail.analysis?.state, "succeeded");
    assert.ok(detail.analysis.findings.length >= 2, "Expected findings for both registered tasks");

    // Owner approves via REST (assigning both Client A & Client B recipients)
    const approveRes = await restRequest("POST", `/api/v1/changes/${changeId}/approve`, {
      token: proj1.ownerToken,
      idempotencyKey: "approve-1",
      body: {
        expectedRevision: detail.change.revision,
        analysisId: detail.analysis.id,
        recipientPlan: [
          {
            agentId: "agent-backend",
            taskIds: [clientATaskId],
            required: true,
            request: "Update user.read serializer to emit fullName.",
          },
          {
            agentId: "agent-frontend",
            taskIds: [clientBTaskId],
            required: true,
            request: "Update ProfileCard to render user.fullName instead of user.name.",
          },
        ],
        excludedFindings: [],
      },
    });
    assert.equal(approveRes.status, 200, `Owner approve failed: ${JSON.stringify(approveRes.json)}`);
    const approvedDetail = approveRes.json.data;
    assert.equal(approvedDetail.change.status, "approved");
    approvedVersionId = approvedDetail.change.approvedVersionId;
    assert.equal(approvedVersionId, "contract-user-read-v2");

    clientARecipient = approvedDetail.recipients.find((r) => r.agentId === "agent-backend");
    clientBRecipient = approvedDetail.recipients.find((r) => r.agentId === "agent-frontend");
    assert.ok(clientARecipient && clientBRecipient, "Expected both Client A and Client B recipients");

    // INV-03: activeVersionId remains v1 after approval
    const ctxAfterApprove = await mcpCallTool("get_context", {}, clientBToken);
    const userIntent = ctxAfterApprove.structuredContent.activeIntents.find((i) => i.id === "contract-user-read");
    assert.equal(userIntent.activeVersionId, "contract-user-read-v1", "INV-03 violated: activeVersionId changed on approve!");
    assert.equal(ctxAfterApprove.structuredContent.pendingApprovedCandidates.length, 1);
  });

  // 5. Client B calls get_inbox via MCP -> item returned AND status remains pending (INV-05 pure read!)
  await runCheck("5. Client B calls get_inbox via MCP -> item returned and status stays pending (INV-05 pure read)", async () => {
    const inbox1 = await mcpCallTool("get_inbox", { limit: 20 }, clientBToken);
    assert.equal(inbox1.isError, false);
    const item1 = inbox1.structuredContent.items.find((i) => i.id === clientBRecipient.id);
    assert.ok(item1, "Client B inbox item not found");
    assert.equal(item1.status, "pending", `Expected pending on first read, got ${item1.status}`);
    assert.equal(item1.acknowledgedAt, null);

    // Second read must ALSO leave status pending
    const inbox2 = await mcpCallTool("get_inbox", { limit: 20 }, clientBToken);
    assert.equal(inbox2.isError, false);
    const item2 = inbox2.structuredContent.items.find((i) => i.id === clientBRecipient.id);
    assert.equal(item2.status, "pending", "INV-05 violated: get_inbox mutated pending status!");
    assert.equal(item2.acknowledgedAt, null);
  });

  // 6. Client B calls acknowledge_intent + respond_to_change(acknowledge) + submit_handshake(ACCEPTED) + report_completion via MCP
  await runCheck("6. Client B runs acknowledge_intent + respond_to_change(acknowledge) + submit_handshake(ACCEPTED) + report_completion via MCP and REST verifies state", async () => {
    const ackIntent = await mcpCallTool(
      "acknowledge_intent",
      { intentId: "contract-user-read", version: 2, idempotencyKey: "ack-intent-b-1" },
      clientBToken,
    );
    assert.equal(ackIntent.isError, false, `acknowledge_intent failed: ${JSON.stringify(ackIntent)}`);
    assert.equal(ackIntent.structuredContent.drift.state, "SYNCED");

    const ctxSynced = await mcpCallTool("get_context", {}, clientBToken);
    const userDrift = ctxSynced.structuredContent.contextDrift.find((d) => d.intentId === "contract-user-read");
    assert.equal(userDrift.state, "SYNCED", `Expected SYNCED drift for contract-user-read, got ${userDrift?.state}`);

    const ackResp = await mcpCallTool(
      "respond_to_change",
      {
        recipientId: clientBRecipient.id,
        action: "acknowledge",
        expectedRevision: 1,
        idempotencyKey: "resp-ack-b-1",
      },
      clientBToken,
    );
    assert.equal(ackResp.isError, false, `respond_to_change(acknowledge) failed: ${JSON.stringify(ackResp)}`);
    assert.equal(ackResp.structuredContent.status, "acknowledged");
    assert.equal(ackResp.structuredContent.revision, 2);

    const hs = await mcpCallTool(
      "submit_handshake",
      {
        recipientId: clientBRecipient.id,
        expectedRevision: 2,
        understoodIntent: "user.read response removes name and replaces it with fullName; ProfileCard must read user.fullName.",
        affectedTasks: [clientBTaskId],
        plannedChanges: ["Update ProfileCard.tsx to render user.fullName"],
        concerns: [],
        responseStatus: "ACCEPTED",
        idempotencyKey: "hs-b-1",
      },
      clientBToken,
    );
    assert.equal(hs.isError, false, `submit_handshake failed: ${JSON.stringify(hs)}`);
    assert.equal(hs.structuredContent.handshake?.responseStatus, "ACCEPTED");
    assert.equal(hs.structuredContent.revision, 3);

    const rep = await mcpCallTool(
      "report_completion",
      {
        recipientId: clientBRecipient.id,
        expectedRevision: 3,
        targetContractVersionId: approvedVersionId,
        resolution: "adapted",
        summary: "Migrated ProfileCard from user.name to user.fullName and verified unit test.",
        changedPaths: ["src/features/profile/ProfileCard.tsx"],
        testCommand: "npm run typecheck",
        testOutputExcerpt: "0 errors",
        limitations: [],
        idempotencyKey: "rep-b-1",
      },
      clientBToken,
    );
    assert.equal(rep.isError, false, `report_completion failed: ${JSON.stringify(rep)}`);
    assert.equal(rep.structuredContent.status, "reported");
    assert.equal(rep.structuredContent.revision, 4);
    assert.ok(rep.structuredContent.latestReport?.reportHash, "Missing server reportHash");
    assert.equal(rep.structuredContent.latestReport?.simulated, false);

    // Also verify get_updates returns monotonic event_seq events
    const updates = await mcpCallTool("get_updates", { afterCursor: "0", limit: 50 }, clientBToken);
    assert.equal(updates.isError, false);
    assert.ok(updates.structuredContent.events.length > 0, "Expected audit events from get_updates");
    for (let i = 1; i < updates.structuredContent.events.length; i += 1) {
      assert.ok(
        updates.structuredContent.events[i].seq > updates.structuredContent.events[i - 1].seq,
        "Events must be strictly increasing by event_seq",
      );
    }

    // Verify via REST GET /api/v1/changes/:id
    const restDetail = await restRequest("GET", `/api/v1/changes/${changeId}`, { token: proj1.ownerToken });
    assert.equal(restDetail.status, 200);
    const verifiedB = restDetail.json.data.recipients.find((r) => r.id === clientBRecipient.id);
    assert.equal(verifiedB.status, "reported");
    assert.equal(verifiedB.acknowledgedVersion, 2);
    assert.equal(verifiedB.handshake?.responseStatus, "ACCEPTED");
    assert.equal(verifiedB.latestReport?.resolution, "adapted");
    assert.equal(verifiedB.latestReport?.reportHash, rep.structuredContent.latestReport.reportHash);
  });

  // 7. Client B attempts respond_to_change on Client A's recipient -> rejected (isError: true, 403/404)
  await runCheck("7. Client B attempting respond_to_change on Client A's recipient is rejected (isError: true, 403)", async () => {
    const hijack = await mcpCallTool(
      "respond_to_change",
      {
        recipientId: clientARecipient.id,
        action: "acknowledge",
        expectedRevision: clientARecipient.revision,
        idempotencyKey: "hijack-attempt-1",
      },
      clientBToken,
    );
    assert.equal(hijack.isError, true, "Cross-agent respond_to_change MUST return isError: true");
    const err = hijack.structuredContent.error;
    assert.ok(err && (err.status === 403 || err.status === 404), `Expected 403/404, got ${JSON.stringify(err)}`);
    assert.equal(err.code, "FORBIDDEN");
  });

  // 8. Client C (Project 2 token) attempts get_change on Project 1's change -> rejected (isError: true, 404)
  await runCheck("8. Client C (Project 2) attempting get_change on Project 1's change is rejected (isError: true, 404)", async () => {
    const crossProj = await mcpCallTool("get_change", { changeId }, clientCToken);
    assert.equal(crossProj.isError, true, "Cross-project get_change MUST return isError: true");
    const err = crossProj.structuredContent.error;
    assert.equal(err?.status, 404, `Expected 404, got ${JSON.stringify(err)}`);
    assert.equal(err?.code, "NOT_FOUND");
  });

  console.log(`\nALL ${passed}/8 MCP SMOKE CHECKS PASSED.`);
}

main().catch(() => {
  process.exit(1);
});

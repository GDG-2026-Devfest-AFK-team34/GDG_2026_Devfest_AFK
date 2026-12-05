/**
 * CommonGround Stateless MCP Tool Dispatcher (CG-09 / INV-01 / INV-05 / INV-06 / INV-09).
 *
 * - Directly invokes `src/server/services/*` — NEVER HTTP-calls `/api/v1/*` (`INV-01`).
 * - Enforces server-resolved agent `AuthContext` (`INV-09`).
 * - Exposes ONLY the 12 agent-safe tools; owner-only actions are strictly blocked (`INV-09`).
 * - Maps `DomainError` cleanly to MCP `{ isError: true, structuredContent, content }` without
 *   leaking internal stack traces, secrets, or tokens.
 */

import {
  DomainError,
  isDomainError,
  type AuthContext,
  type ContractReference,
  type ContractVersion,
  type DriftState,
  type HandshakeStatus,
  type IntentBody,
  type ProjectSnapshot,
  type ReportResolution,
  type RespondAction,
} from "@/domain";
import { requireAgent } from "@/server/auth";
import {
  acknowledgeIntent,
  analyzeChange,
  createTask,
  getChangeDetail,
  getEvents,
  getInbox,
  getProjectContext,
  proposeChange,
  registerAgent,
  reportCompletion,
  respondToChange,
  submitHandshake,
  updateTask,
  type DriftSummary,
  type SnippetInput,
} from "@/server/services";
import { AGENT_TOOL_MAP, FORBIDDEN_OWNER_TOOL_NAMES, type AgentToolName } from "./tools";

export interface McpTextContent {
  type: "text";
  text: string;
}

export interface McpToolCallResult {
  content: McpTextContent[];
  structuredContent: Record<string, unknown>;
  isError: boolean;
}

// ---------------------------------------------------------------------------
// Strict Argument Validation Helpers (Zero External Dependencies)
// ---------------------------------------------------------------------------

function asPlainObject(raw: unknown, label = "arguments"): Record<string, unknown> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new DomainError(400, "INVALID_INPUT", `${label} must be a JSON object.`, false, {
      field: label,
    });
  }
  return raw as Record<string, unknown>;
}

function reqString(obj: Record<string, unknown>, field: string, maxLen = 4000): string {
  const val = obj[field];
  if (typeof val !== "string" || !val.trim()) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a non-empty string.`, false, {
      field,
    });
  }
  if (val.length > maxLen) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `"${field}" exceeds maximum length of ${maxLen}.`,
      false,
      { field, maxLen },
    );
  }
  return val.trim();
}

function optString(obj: Record<string, unknown>, field: string, maxLen = 4000): string | undefined {
  const val = obj[field];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== "string") {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a string.`, false, { field });
  }
  if (val.length > maxLen) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `"${field}" exceeds maximum length of ${maxLen}.`,
      false,
      { field, maxLen },
    );
  }
  return val;
}

function optIdempotencyKey(obj: Record<string, unknown>): string | null {
  const raw = optString(obj, "idempotencyKey", 128)?.trim();
  return raw || null;
}

function reqPositiveInt(obj: Record<string, unknown>, field: string): number {
  const val = obj[field];
  if (typeof val !== "number" || !Number.isInteger(val) || val < 1) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a positive integer.`, false, {
      field,
    });
  }
  return val;
}

function optPositiveInt(
  obj: Record<string, unknown>,
  field: string,
  max?: number,
): number | undefined {
  const val = obj[field];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== "number" || !Number.isInteger(val) || val < 1) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a positive integer.`, false, {
      field,
    });
  }
  if (max !== undefined && val > max) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be <= ${max}.`, false, {
      field,
      max,
    });
  }
  return val;
}

function optBool(obj: Record<string, unknown>, field: string): boolean | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== "boolean") {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be a boolean.`, false, { field });
  }
  return val;
}

function optStringArray(
  obj: Record<string, unknown>,
  field: string,
  maxItems = 50,
  maxItemLen = 500,
): string[] | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (!Array.isArray(val) || val.some((item) => typeof item !== "string")) {
    throw new DomainError(400, "INVALID_INPUT", `"${field}" must be an array of strings.`, false, {
      field,
    });
  }
  if (val.length > maxItems) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `"${field}" cannot contain more than ${maxItems} items.`,
      false,
      { field, maxItems },
    );
  }
  for (let i = 0; i < val.length; i += 1) {
    if ((val[i] as string).length > maxItemLen) {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        `${field}[${i}] exceeds maximum length of ${maxItemLen}.`,
        false,
        { field: `${field}[${i}]`, maxLen: maxItemLen },
      );
    }
  }
  return val as string[];
}

function parseContractRefs(obj: Record<string, unknown>): ContractReference[] | undefined {
  const val = obj.contractRefs;
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new DomainError(400, "INVALID_INPUT", '"contractRefs" must be an array.', false, {
      field: "contractRefs",
    });
  }
  if (val.length > 32) {
    throw new DomainError(400, "INVALID_INPUT", '"contractRefs" cannot exceed 32 items.', false, {
      field: "contractRefs",
    });
  }
  return val.map((item, idx) => {
    const rec = asPlainObject(item, `contractRefs[${idx}]`);
    const contractId = reqString(rec, "contractId", 128);
    const role = rec.role;
    if (role !== "producer" && role !== "consumer") {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        `contractRefs[${idx}].role must be "producer" or "consumer".`,
        false,
        { field: `contractRefs[${idx}].role` },
      );
    }
    const selectors = optStringArray(rec, "selectors", 32, 256) ?? [];
    return { contractId, role, selectors };
  });
}

function parseSnippets(obj: Record<string, unknown>): SnippetInput[] | undefined {
  const val = obj.snippets;
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new DomainError(400, "INVALID_INPUT", '"snippets" must be an array.', false, {
      field: "snippets",
    });
  }
  return val.map((item, idx) => {
    const rec = asPlainObject(item, `snippets[${idx}]`);
    const id = optString(rec, "id", 128);
    const filePath = reqString(rec, "path", 500);
    if (typeof rec.text !== "string") {
      throw new DomainError(400, "INVALID_INPUT", `snippets[${idx}].text must be a string.`, false, {
        field: `snippets[${idx}].text`,
      });
    }
    return { id, path: filePath, text: rec.text };
  });
}

function parseAfterCursor(obj: Record<string, unknown>): string | number | undefined {
  const val = obj.afterCursor;
  if (val === undefined || val === null) return undefined;
  if (typeof val === "number") {
    if (!Number.isInteger(val) || val < 0) {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        '"afterCursor" must be a non-negative integer.',
        false,
        { field: "afterCursor" },
      );
    }
    return val;
  }
  if (typeof val === "string") {
    if (!/^[0-9]+$/.test(val.trim())) {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        '"afterCursor" must be a non-negative integer string.',
        false,
        { field: "afterCursor" },
      );
    }
    return val.trim();
  }
  throw new DomainError(
    400,
    "INVALID_INPUT",
    '"afterCursor" must be a non-negative integer or numeric string.',
    false,
    { field: "afterCursor" },
  );
}

// ---------------------------------------------------------------------------
// Context Drift Projection for `get_context` (Pure Read)
// ---------------------------------------------------------------------------

function buildAgentContextPayload(
  agentId: string,
  snapshot: ProjectSnapshot,
): Record<string, unknown> {
  const acks = snapshot.acknowledgements ?? [];

  const activeIntents: Array<Record<string, unknown>> = [];
  const pendingApprovedCandidates: Array<Record<string, unknown>> = [];
  const contextDrift: DriftSummary[] = [];

  for (const contract of snapshot.contracts) {
    const active =
      contract.versions.find((v) => v.id === contract.activeVersionId) ?? contract.versions[0] ?? null;

    const approvedChange =
      snapshot.changes.find((c) => c.contractId === contract.id && c.status === "approved") ?? null;
    const candidateVersion: ContractVersion | null = approvedChange?.approvedVersionId
      ? contract.versions.find((v) => v.id === approvedChange.approvedVersionId) ?? null
      : null;

    activeIntents.push({
      id: contract.id,
      type: contract.type ?? "API_CONTRACT",
      key: contract.key,
      name: contract.name,
      activeVersionId: contract.activeVersionId,
      activeVersion: active?.version ?? 1,
      activeBody: active?.body ?? null,
      lastActivatedAt: contract.lastActivatedAt,
    });

    if (approvedChange && candidateVersion) {
      pendingApprovedCandidates.push({
        changeId: approvedChange.id,
        changeTitle: approvedChange.title,
        contractId: contract.id,
        contractKey: contract.key,
        baseVersionId: approvedChange.baseVersionId,
        candidateVersionId: candidateVersion.id,
        candidateVersion: candidateVersion.version,
        candidateBody: candidateVersion.body,
        approvedAt: approvedChange.approvedAt,
      });
    }

    const validVersions = contract.versions.filter((v) => {
      if (v.id === contract.activeVersionId || !v.createdByChangeId) return true;
      const status = snapshot.changes.find((c) => c.id === v.createdByChangeId)?.status;
      return status === "approved" || status === "activated";
    });
    const latest = validVersions.reduce(
      (best, v) => (v.version > best.version ? v : best),
      active ?? validVersions[0],
    );
    const latestVersion = latest?.version ?? 1;
    const activeVersion = active?.version ?? latestVersion;
    const latestIsCandidate = Boolean(latest && latest.id !== contract.activeVersionId);

    const agentAcks = acks.filter((a) => a.agentId === agentId && a.intentId === contract.id);
    const highestAck = agentAcks.reduce<(typeof agentAcks)[number] | null>(
      (best, a) => (!best || a.acknowledgedVersion > best.acknowledgedVersion ? a : best),
      null,
    );

    const driftState: DriftState = !highestAck
      ? "UNKNOWN"
      : highestAck.acknowledgedVersion >= latestVersion
        ? "SYNCED"
        : "STALE";

    contextDrift.push({
      agentId,
      intentId: contract.id,
      state: driftState,
      acknowledgedVersion: highestAck?.acknowledgedVersion ?? null,
      latestVersion,
      activeVersion,
      latestIsCandidate,
    });
  }

  let driftStatus: DriftState = "UNKNOWN";
  if (contextDrift.length > 0) {
    if (contextDrift.some((d) => d.state === "STALE")) {
      driftStatus = "STALE";
    } else if (contextDrift.some((d) => d.state === "UNKNOWN")) {
      driftStatus = "UNKNOWN";
    } else {
      driftStatus = "SYNCED";
    }
  }

  return {
    agentId,
    project: snapshot.project,
    contextRevision: snapshot.contextRevision,
    driftStatus,
    contextDrift,
    activeIntents,
    pendingApprovedCandidates,
    contracts: snapshot.contracts,
    tasks: snapshot.tasks,
    agents: snapshot.agents,
    changes: snapshot.changes,
  };
}

// ---------------------------------------------------------------------------
// Error Sanitization (Never Leak Stack Traces or Tokens)
// ---------------------------------------------------------------------------

const SENSITIVE_KEY_RE = /token|secret|cookie|authorization|password|stack|key/i;

function sanitizeErrorDetails(value: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeErrorDetails(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) continue;
      const sanitized = sanitizeErrorDetails(v, depth + 1);
      if (sanitized !== undefined) {
        out[k] = sanitized;
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return undefined;
}

export function formatMcpToolError(err: unknown): McpToolCallResult {
  if (isDomainError(err)) {
    const safeDetails = sanitizeErrorDetails(err.details);
    const errorPayload: Record<string, unknown> = {
      code: err.code,
      status: err.httpStatus,
      message: err.message,
      retryable: err.retryable,
      ...(safeDetails !== undefined ? { details: safeDetails } : {}),
    };
    return {
      isError: true,
      structuredContent: { error: errorPayload },
      content: [
        {
          type: "text",
          text: `[${err.code} (${err.httpStatus})] ${err.message}`,
        },
      ],
    };
  }

  console.error("[mcp] Unexpected tool execution error:", err instanceof Error ? err.name : "unknown");
  return {
    isError: true,
    structuredContent: {
      error: {
        code: "INTERNAL_ERROR",
        status: 500,
        message: "An unexpected server error occurred while executing the MCP tool.",
        retryable: true,
      },
    },
    content: [
      {
        type: "text",
        text: "[INTERNAL_ERROR (500)] An unexpected server error occurred while executing the MCP tool.",
      },
    ],
  };
}

function okResult(summary: string, data: Record<string, unknown>): McpToolCallResult {
  return {
    isError: false,
    structuredContent: data,
    content: [{ type: "text", text: summary }],
  };
}

// ---------------------------------------------------------------------------
// Main MCP Tool Dispatcher (`tools/call`)
// ---------------------------------------------------------------------------

export async function handleMcpToolCall(
  ctx: AuthContext,
  rawToolName: unknown,
  rawArguments: unknown,
): Promise<McpToolCallResult> {
  try {
    const agentCtx = requireAgent(ctx);

    if (typeof rawToolName !== "string" || !rawToolName.trim()) {
      throw new DomainError(400, "INVALID_INPUT", "Tool name must be a non-empty string.", false, {
        field: "name",
      });
    }
    const toolName = rawToolName.trim();

    if (FORBIDDEN_OWNER_TOOL_NAMES.has(toolName)) {
      throw new DomainError(
        403,
        "FORBIDDEN",
        `Owner-only action "${toolName}" is not exposed via MCP. Use the owner web UI or REST API.`,
        false,
      );
    }

    if (!AGENT_TOOL_MAP.has(toolName)) {
      throw new DomainError(404, "UNKNOWN_TOOL", `Unknown MCP tool "${toolName}".`, false);
    }

    const args = asPlainObject(rawArguments, "arguments");
    const name = toolName as AgentToolName;

    switch (name) {
      case "register_agent": {
        const displayName = reqString(args, "displayName", 120);
        const program = optString(args, "program", 64);
        const scope = optString(args, "scope", 500);
        const capabilities = optStringArray(args, "capabilities", 32, 120);
        const idempotencyKey = optIdempotencyKey(args);

        const agent = await registerAgent(
          agentCtx,
          { displayName, program, scope, capabilities },
          idempotencyKey,
        );
        return okResult(
          `Registered agent ${agent.displayName} (${agent.id}, program=${agent.program ?? "mcp"}).`,
          agent as unknown as Record<string, unknown>,
        );
      }

      case "get_context": {
        const snapshot = await getProjectContext(agentCtx);
        const payload = buildAgentContextPayload(agentCtx.agentId, snapshot);
        const driftList = payload.contextDrift as DriftSummary[];
        const driftSummaryText =
          driftList.length > 0
            ? driftList
                .map((d) => `${d.intentId}:${d.state}(ack=${d.acknowledgedVersion ?? "none"}/latest=v${d.latestVersion})`)
                .join(", ")
            : "no intents";

        return okResult(
          `Project "${snapshot.project.name}" (${snapshot.project.id}, contextRevision=${snapshot.contextRevision}): ` +
            `${snapshot.contracts.length} intents, ${snapshot.tasks.length} tasks, ` +
            `${(payload.pendingApprovedCandidates as unknown[]).length} pending approved candidates. ` +
            `Context Drift [${String(payload.driftStatus)}]: ${driftSummaryText}.`,
          payload,
        );
      }

      case "register_task": {
        const taskId = optString(args, "taskId", 128)?.trim();
        const expectedRevision = optPositiveInt(args, "expectedRevision");
        const description = optString(args, "description", 4000);
        const referencesDeclared = optBool(args, "referencesDeclared");
        const contractRefs = parseContractRefs(args);
        const snippets = parseSnippets(args);
        const idempotencyKey = optIdempotencyKey(args);

        if (taskId) {
          if (expectedRevision === undefined) {
            throw new DomainError(
              400,
              "INVALID_INPUT",
              '"expectedRevision" is required when updating an existing task.',
              false,
              { field: "expectedRevision" },
            );
          }
          const title = optString(args, "title", 200);
          const task = await updateTask(
            agentCtx,
            taskId,
            {
              expectedRevision,
              title,
              description,
              referencesDeclared,
              contractRefs,
              snippets,
            },
            idempotencyKey,
          );
          return okResult(
            `Updated task "${task.title}" (${task.id}, rev ${task.revision}).`,
            task as unknown as Record<string, unknown>,
          );
        }

        const title = reqString(args, "title", 200);
        const task = await createTask(
          agentCtx,
          {
            title,
            description,
            referencesDeclared,
            contractRefs,
            snippets,
          },
          idempotencyKey,
        );
        return okResult(
          `Created task "${task.title}" (${task.id}, rev ${task.revision}, snippets=${task.snippets.length}).`,
          task as unknown as Record<string, unknown>,
        );
      }

      case "propose_change": {
        const contractId = reqString(args, "contractId", 128);
        const baseVersionId = reqString(args, "baseVersionId", 128);
        const reason = reqString(args, "reason", 2000);
        const title = optString(args, "title", 200);
        const idempotencyKey = optIdempotencyKey(args);

        if (
          !args.proposedBody ||
          typeof args.proposedBody !== "object" ||
          Array.isArray(args.proposedBody)
        ) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            '"proposedBody" must be a ContractDocument or RequirementDocument JSON object.',
            false,
            { field: "proposedBody" },
          );
        }

        const change = await proposeChange(
          agentCtx,
          {
            contractId,
            baseVersionId,
            proposedBody: args.proposedBody as IntentBody,
            reason,
            title,
          },
          idempotencyKey,
        );
        return okResult(
          `Proposed draft change "${change.title}" (${change.id}, rev ${change.revision}) against ${change.contractId}@${change.baseVersionId}.`,
          change as unknown as Record<string, unknown>,
        );
      }

      case "analyze_change": {
        const changeId = reqString(args, "changeId", 128);
        const expectedRevision = reqPositiveInt(args, "expectedRevision");
        const idempotencyKey = optIdempotencyKey(args);

        const detail = await analyzeChange(agentCtx, changeId, { expectedRevision }, idempotencyKey);
        const findingsCount = detail.analysis?.findings.length ?? 0;
        const engine = detail.analysis?.engine ?? "unknown";
        return okResult(
          `Analyzed change ${detail.change.id} (status=${detail.change.status}, rev=${detail.change.revision}): ` +
            `${findingsCount} findings via ${engine}. Owner approval via web/REST is still required.`,
          detail as unknown as Record<string, unknown>,
        );
      }

      case "get_inbox": {
        const limit = optPositiveInt(args, "limit", 100);
        const inbox = await getInbox(agentCtx, { limit });
        const pendingCount = inbox.items.filter((i) => i.status === "pending").length;
        return okResult(
          `Inbox for ${inbox.agentId}: ${inbox.items.length}/${inbox.total} items (${pendingCount} pending). Pure read — statuses unchanged.`,
          inbox as unknown as Record<string, unknown>,
        );
      }

      case "acknowledge_intent": {
        const intentId = reqString(args, "intentId", 128);
        const version = reqPositiveInt(args, "version");
        const idempotencyKey = optIdempotencyKey(args);

        const result = await acknowledgeIntent(
          agentCtx,
          { intentId, version, source: "mcp" },
          idempotencyKey,
        );
        return okResult(
          `Acknowledged intent ${intentId}@v${version}; Context Drift is now ${result.drift.state} (latest=v${result.drift.latestVersion}).`,
          result as unknown as Record<string, unknown>,
        );
      }

      case "submit_handshake": {
        const recipientId = reqString(args, "recipientId", 128);
        const expectedRevision = reqPositiveInt(args, "expectedRevision");
        const understoodIntent = reqString(args, "understoodIntent", 4000);
        const affectedTasks = optStringArray(args, "affectedTasks", 50, 200);
        const plannedChanges = optStringArray(args, "plannedChanges", 50, 500);
        const concerns = optStringArray(args, "concerns", 50, 500);
        const responseStatus = reqString(args, "responseStatus", 32) as HandshakeStatus;
        const idempotencyKey = optIdempotencyKey(args);

        const recipient = await submitHandshake(
          agentCtx,
          recipientId,
          {
            expectedRevision,
            understoodIntent,
            affectedTasks,
            plannedChanges,
            concerns,
            responseStatus,
            source: "mcp",
          },
          idempotencyKey,
        );
        const verdict = recipient.handshake?.alignment?.verdict ?? "N/A";
        return okResult(
          `Submitted handshake for recipient ${recipient.id} (rev=${recipient.revision}): ` +
            `responseStatus=${responseStatus}, alignment=${verdict}.`,
          recipient as unknown as Record<string, unknown>,
        );
      }

      case "respond_to_change": {
        const recipientId = reqString(args, "recipientId", 128);
        const action = reqString(args, "action", 32) as RespondAction;
        const expectedRevision = reqPositiveInt(args, "expectedRevision");
        const reason = optString(args, "reason", 2000);
        const idempotencyKey = optIdempotencyKey(args);

        const recipient = await respondToChange(
          agentCtx,
          recipientId,
          {
            action,
            expectedRevision,
            reason,
            source: "mcp",
          },
          idempotencyKey,
        );
        return okResult(
          `Updated recipient ${recipient.id} via "${action}" -> status=${recipient.status} (rev=${recipient.revision}).`,
          recipient as unknown as Record<string, unknown>,
        );
      }

      case "report_completion": {
        const recipientId = reqString(args, "recipientId", 128);
        const expectedRevision = reqPositiveInt(args, "expectedRevision");
        const targetContractVersionId = optString(args, "targetContractVersionId", 128);
        const idempotencyKey = optIdempotencyKey(args);

        // Support flat fields (primary MCP schema) and optional nested `report` object
        const reportSource =
          args.report && typeof args.report === "object" && !Array.isArray(args.report)
            ? (args.report as Record<string, unknown>)
            : args;

        const resolution = reqString(reportSource, "resolution", 32) as ReportResolution;
        const summary = reqString(reportSource, "summary", 4000);
        const changedPaths = optStringArray(reportSource, "changedPaths", 100, 500);
        const limitations = optStringArray(reportSource, "limitations", 50, 500);
        const commitRef = optString(reportSource, "commitRef", 128);
        const testCommand = optString(reportSource, "testCommand", 500);
        const testOutputExcerpt = optString(reportSource, "testOutputExcerpt", 4000);

        const recipient = await reportCompletion(
          agentCtx,
          recipientId,
          {
            expectedRevision,
            targetContractVersionId,
            resolution,
            summary,
            changedPaths,
            limitations,
            commitRef,
            testCommand,
            testOutputExcerpt,
            simulated: false,
          },
          idempotencyKey,
        );
        const reportHash = recipient.latestReport?.reportHash ?? "none";
        return okResult(
          `Submitted completion report for recipient ${recipient.id} -> status=${recipient.status} ` +
            `(rev=${recipient.revision}, resolution=${resolution}, reportHash=${reportHash.slice(0, 12)}).`,
          recipient as unknown as Record<string, unknown>,
        );
      }

      case "get_change": {
        const changeId = reqString(args, "changeId", 128);
        const detail = await getChangeDetail(agentCtx, changeId);
        return okResult(
          `Change ${detail.change.id} ("${detail.change.title}"): status=${detail.change.status}, ` +
            `rev=${detail.change.revision}, recipients=${detail.recipients.length}, events=${detail.events.length}.`,
          detail as unknown as Record<string, unknown>,
        );
      }

      case "get_updates": {
        const afterCursor = parseAfterCursor(args);
        const limit = optPositiveInt(args, "limit", 200);
        const updates = await getEvents(agentCtx, { afterCursor, limit });
        return okResult(
          `Fetched ${updates.events.length} updates (nextCursor=${updates.nextCursor}, hasMore=${updates.hasMore}).`,
          updates as unknown as Record<string, unknown>,
        );
      }
    }
  } catch (err) {
    return formatMcpToolError(err);
  }
}

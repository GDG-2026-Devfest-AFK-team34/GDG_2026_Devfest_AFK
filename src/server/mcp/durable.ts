/**
 * MCP tools on the durable Postgres-backed services (CG-03 / CG-09).
 *
 * Every tool calls the same `createBackend()` services as the REST API: there is
 * no separate state and no duplicated business rule. Owner decisions (approve,
 * confirm, request-changes, activate, reject, resolve handshake) are not tools,
 * and the services reject them for an agent credential anyway.
 *
 * MCP does not wake an inactive agent. Coordination is a persisted inbox plus
 * explicit tool calls.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import * as api from "@/domain/api";
import { revision, uuid } from "@/domain/contracts";
import type { AuthContext } from "@/domain/contracts";
import { BusinessError, ensure } from "@/server/services/core";
import { backend } from "@/server/services/integration";
import { changeDto, dto, recipientDto } from "@/server/services/read-model";

type Backend = ReturnType<typeof backend>;

const idempotencyKey = api.IdempotencyKeySchema.optional()
  .describe("Optional. Send the same key again only to retry a call whose result you did not see: the stored result is returned. Without a key every call is a new request.");
const reason = z.string().trim().min(1).max(4000);
const limit = z.number().int().min(1).max(100).optional();
/** Recipient states in which the agent still has something to do on an approved change. */
const AGENT_ACTION_STATUSES = ["pending", "acknowledged", "in_progress", "blocked"];

const inputs = {
  register_agent: api.RegisterAgentSchema.extend({ idempotencyKey }),
  get_context: z.strictObject({}),
  register_task: api.TaskSchema.omit({ ownerAgentId: true }).extend({ idempotencyKey }),
  propose_change: api.ProposeChangeSchema.extend({ idempotencyKey }),
  analyze_change: z.strictObject({ changeId: uuid, expectedRevision: revision, idempotencyKey }),
  get_change: z.strictObject({ changeId: uuid }),
  get_inbox: z.strictObject({ limit }),
  respond_to_change: z.strictObject({
    recipientId: uuid,
    expectedRevision: revision,
    action: z.enum(["acknowledge", "start", "block", "resume"]),
    targetVersionId: uuid.optional().describe("Required for acknowledge: the exact candidate version from get_inbox."),
    handshake: api.HandshakeSchema.optional().describe("Required for acknowledge: your understanding and adaptation plan."),
    reason: reason.optional().describe("Required for block."),
    idempotencyKey,
  }),
  acknowledge_intent: z.strictObject({ intentId: uuid, versionId: uuid, idempotencyKey }),
  report_completion: api.ReportSchema.extend({ recipientId: uuid, idempotencyKey }),
  get_updates: z.strictObject({ afterCursor: z.string().optional(), limit }),
} as const;

type ToolName = keyof typeof inputs;
type Input<K extends ToolName> = Omit<z.infer<(typeof inputs)[K]>, "idempotencyKey">;

const descriptions: Record<ToolName, string> = {
  register_agent: "Set this agent's display name and program in the shared project.",
  get_context: "Read the project's current intents (API contracts and natural-language requirements) with versions, registered tasks, agents, and this agent's context drift (SYNCED / STALE / UNKNOWN). Reading context does not acknowledge anything.",
  register_task: "Register a task this agent owns, with the intents it depends on (contractRefs) and optional source snippets used as evidence by impact analysis.",
  propose_change: "Propose a change to an intent. proposedBody is a structured API contract for API_CONTRACT or plain text for REQUIREMENT. The proposal is a draft; only the human owner can approve it.",
  analyze_change: "Run impact analysis for a change this agent proposed. A provider failure is returned as an error, never as a fabricated result.",
  get_change: "Read a change with its previous content, latest analysis, and this agent's own request.",
  get_inbox: "Read the persisted change requests addressed to this agent, including the target version and the response each one still needs. Reading the inbox does not acknowledge anything.",
  respond_to_change: "Respond to a change request. acknowledge needs the exact targetVersionId and a semantic handshake (understanding, affected tasks, planned changes, concerns, ACCEPTED / NEEDS_CLARIFICATION / OBJECTED). start, block and resume move the work state.",
  acknowledge_intent: "Explicitly acknowledge the currently active version of an intent this agent depends on.",
  report_completion: "Report the adaptation with implementation and test evidence. A report is not a confirmation: the human owner confirms it separately.",
  get_updates: "Read the project's audit events after a cursor.",
};

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _draft, ...rest } = z.toJSONSchema(schema, { unrepresentable: "any", io: "input" }) as Record<string, unknown>;
  void _draft;
  return rest;
}

export const DURABLE_MCP_TOOLS = (Object.keys(inputs) as ToolName[]).map((name) => ({
  name,
  description: descriptions[name],
  inputSchema: jsonSchema(inputs[name]),
}));

export const DURABLE_MCP_INSTRUCTIONS =
  "CommonGround synchronizes development intent between independent coding agents. " +
  "Before starting a task and at meaningful checkpoints, call get_context and get_inbox. " +
  "For each pending request, call respond_to_change with action=acknowledge, the exact targetVersionId and your handshake; " +
  "then start, and report_completion with evidence. Approval, confirmation and activation belong to the human owner and are not tools. " +
  "Nothing here wakes an inactive agent: state is a persisted inbox that you poll explicitly.";

type Handlers = { [K in ToolName]: (c: AuthContext, input: Input<K>, key: string, b: Backend) => Promise<unknown> };

const handlers: Handlers = {
  register_agent: async (c, input, key, b) => dto(await b.projectWrites.registerAgent(c, input, key)),
  get_context: async (c, _input, _key, b) => {
    const context = await b.reads.context(c);
    const inbox = await b.writes.inbox(c, 100);
    return {
      me: { projectId: c.projectId, agentId: c.agentId },
      ...context,
      openRequests: inbox.filter((r) => r.change_status === "approved" && AGENT_ACTION_STATUSES.includes(String(r.status))).length,
      note: "Reading context is not an acknowledgement. Use respond_to_change or acknowledge_intent.",
    };
  },
  register_task: async (c, input, key, b) => dto(await b.projectWrites.createTask(c, input, key)),
  propose_change: async (c, input, key, b) => {
    const row = await b.writes.propose(c, input, key);
    return changeDto(row, (await b.reads.contract(c, row.contract_id)).type);
  },
  analyze_change: async (c, input, key, b) => {
    await b.writes.analyze(c, input.changeId, input.expectedRevision, key);
    return b.reads.change(c, input.changeId);
  },
  get_change: (c, input, _key, b) => b.reads.change(c, input.changeId),
  get_inbox: async (c, input, _key, b) => {
    const rows = await b.writes.inbox(c, input.limit ?? 50);
    return {
      projectId: c.projectId,
      agentId: c.agentId,
      items: rows.map((r) => ({
        ...recipientDto(r), changeStatus: r.change_status, reason: r.reason, proposedBody: r.proposed_body, intentType: r.intent_type,
      })),
    };
  },
  respond_to_change: async (c, input, key, b) => {
    const { recipientId, action, expectedRevision, targetVersionId, handshake, reason: blockReason } = input;
    const body = action === "acknowledge" ? { action, expectedRevision, targetVersionId, handshake }
      : action === "block" ? { action, expectedRevision, reason: blockReason }
      : { action, expectedRevision };
    return recipientDto(await b.writes.respond(c, recipientId, api.RespondSchema.parse(body), key));
  },
  acknowledge_intent: (c, input, key, b) => b.writes.acknowledgeActive(c, input.intentId, input.versionId, key),
  report_completion: async (c, input, key, b) => {
    const { recipientId, ...report } = input;
    return recipientDto(await b.writes.report(c, recipientId, report, key));
  },
  get_updates: (c, input, _key, b) => b.reads.events(c, api.CursorSchema.parse(input.afterCursor), input.limit ?? 50),
};

export interface DurableMcpResult {
  content: { type: "text"; text: string }[];
  structuredContent: Record<string, unknown>;
  isError: boolean;
}

function result(payload: Record<string, unknown>, isError: boolean): DurableMcpResult {
  return { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: JSON.parse(JSON.stringify(payload)), isError };
}

export function toMcpError(e: unknown): { code: api.ErrorCode; message: string; status: number; details?: unknown } {
  const error = e instanceof BusinessError ? e
    : e instanceof z.ZodError ? new BusinessError("INVALID_INPUT", "Arguments did not match the tool schema", e.issues)
    : new BusinessError("INTERNAL_ERROR");
  if (error !== e && error.code === "INTERNAL_ERROR") console.error("[commonground/mcp] unexpected error:", e instanceof Error ? e.message : e);
  return { code: error.code, message: error.message, status: api.httpStatus[error.code], details: error.details };
}

export function durableMcpEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/** Bearer-only: a browser session cookie is never accepted on the MCP endpoint. */
export async function resolveDurableMcpContext(request: Request, getBackend: () => Backend = backend): Promise<AuthContext> {
  ensure(request.headers.has("authorization"), "UNAUTHENTICATED", "MCP requires an Authorization: Bearer agent token");
  const { auth } = getBackend();
  ensure(auth, "SERVICE_UNAVAILABLE", "Authentication adapter is not connected");
  const c = await auth.resolve(request);
  ensure(c.role === "agent", "FORBIDDEN", "MCP accepts agent credentials only; owner decisions are not exposed as tools");
  return c;
}

export async function callDurableMcpTool(c: AuthContext, name: string, rawArgs: unknown, getBackend: () => Backend = backend): Promise<DurableMcpResult> {
  try {
    ensure(c.role === "agent", "FORBIDDEN", "MCP tools require an agent credential");
    ensure(Object.hasOwn(inputs, name), "NOT_FOUND", `Unknown tool: ${name}`);
    const tool = name as ToolName;
    const { idempotencyKey: supplied, ...input } = inputs[tool].parse(rawArgs ?? {}) as Record<string, unknown>;
    // No derived key: a key computed from the arguments would replay a stored result (or a stored
    // provider failure) for a legitimate repeat call after the state has moved on.
    const key = typeof supplied === "string" ? supplied : `mcp-${randomUUID()}`;
    const run = handlers[tool] as (c: AuthContext, input: unknown, key: string, b: Backend) => Promise<unknown>;
    return result({ data: await run({ ...c, activitySource: "mcp" }, input, key, getBackend()) }, false);
  } catch (e) {
    const { status: _status, ...error } = toMcpError(e);
    void _status;
    return result({ error }, true);
  }
}

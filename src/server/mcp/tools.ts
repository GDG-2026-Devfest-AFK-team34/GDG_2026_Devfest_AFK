/**
 * CommonGround Stateless MCP Tool Catalogue (CG-09 / MCP-01 / INV-09).
 *
 * Exposes EXACTLY 12 agent-safe tools.
 * HARD SECURITY INVARIANT (INV-09):
 * Owner-only actions (`approve`, `reject`, `cancel`, `confirm`, `request_changes`,
 * `resolve_handshake`, `update_approval_policy`, `activate`) MUST NEVER be registered here.
 */

export const MCP_SERVER_INFO = {
  name: "commonground-mcp",
  title: "CommonGround Intent Sync",
  version: "1.0.0",
} as const;

export const MCP_PROTOCOL_VERSION = "2025-06-18" as const;

export const MCP_INSTRUCTIONS =
  "CommonGround synchronizes intent across AI coding agents. " +
  "1) Call get_context before editing to inspect active intents, approved candidates, and Context Drift (SYNCED/STALE/UNKNOWN). " +
  "2) Register your agent/task with register_agent and register_task. " +
  "3) Propose API_CONTRACT or REQUIREMENT changes via propose_change, then run analyze_change (owner approves via web/REST). " +
  "4) Poll get_inbox (pure read — does not acknowledge), then call acknowledge_intent -> respond_to_change(acknowledge) -> submit_handshake -> report_completion. " +
  "Owner-only actions (approve/reject/cancel/confirm/request_changes/activate) are intentionally unavailable in MCP.";

export const AGENT_TOOL_NAMES = [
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
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/** Explicitly blocked owner-only action names for defense-in-depth (INV-09). */
export const FORBIDDEN_OWNER_TOOL_NAMES: ReadonlySet<string> = new Set([
  "approve",
  "approve_change",
  "reject",
  "reject_change",
  "cancel",
  "cancel_change",
  "confirm",
  "confirm_report",
  "request_changes",
  "request-changes",
  "resolve_handshake",
  "update_approval_policy",
  "activate",
  "activate_change",
]);

export interface McpToolDefinition {
  name: AgentToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

const IDEMPOTENCY_KEY_PROP = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description: "Optional idempotency key for safe retries of mutating tool calls.",
} as const;

const CONTRACT_REF_ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["contractId", "role"],
  properties: {
    contractId: { type: "string", minLength: 1, maxLength: 128 },
    role: { type: "string", enum: ["producer", "consumer"] },
    selectors: {
      type: "array",
      maxItems: 32,
      items: { type: "string", minLength: 1, maxLength: 256 },
    },
  },
} as const;

const SNIPPET_ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["path", "text"],
  properties: {
    id: { type: "string", minLength: 1, maxLength: 128 },
    path: { type: "string", minLength: 1, maxLength: 500 },
    text: { type: "string", maxLength: 4000 },
  },
} as const;

const API_CONTRACT_BODY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["contractKey", "method", "path", "description", "responseSchema"],
  properties: {
    contractKey: { type: "string", minLength: 1, maxLength: 128 },
    method: { type: "string", enum: ["GET", "POST", "PUT", "PATCH", "DELETE"] },
    path: { type: "string", minLength: 1, maxLength: 500 },
    description: { type: "string", maxLength: 2000 },
    responseSchema: {
      type: "object",
      description: "JSON schema object (max depth 5; $ref, oneOf, anyOf, allOf are not supported).",
    },
  },
} as const;

const REQUIREMENT_BODY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "contractKey", "statement"],
  properties: {
    kind: { type: "string", const: "requirement" },
    contractKey: { type: "string", minLength: 1, maxLength: 128 },
    statement: { type: "string", minLength: 1, maxLength: 4000 },
    terms: {
      type: "array",
      maxItems: 50,
      items: { type: "string", minLength: 1, maxLength: 128 },
    },
  },
} as const;

export const MCP_AGENT_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "register_agent",
    description:
      "Register or update metadata (displayName, program, scope, capabilities) for the authenticated agent token.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["displayName"],
      properties: {
        displayName: { type: "string", minLength: 1, maxLength: 120 },
        program: { type: "string", minLength: 1, maxLength: 64 },
        scope: { type: "string", maxLength: 500 },
        capabilities: {
          type: "array",
          maxItems: 32,
          items: { type: "string", minLength: 1, maxLength: 120 },
        },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "get_context",
    description:
      "Pure read. Returns active intents/contracts, pending approved candidate versions, registered tasks, and this agent's Context Drift status (SYNCED, STALE, or UNKNOWN).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "register_task",
    description:
      "Create a new task owned by the authenticated agent, or update an existing owned task when taskId and expectedRevision are provided. Increments project contextRevision.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        taskId: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Existing task ID to update. Omit to create a new task.",
        },
        expectedRevision: {
          type: "integer",
          minimum: 1,
          description: "Required when updating an existing task (taskId provided).",
        },
        title: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description: "Task title (required when creating a new task).",
        },
        description: { type: "string", maxLength: 4000 },
        referencesDeclared: { type: "boolean" },
        contractRefs: {
          type: "array",
          maxItems: 32,
          items: CONTRACT_REF_ITEM_SCHEMA,
        },
        snippets: {
          type: "array",
          maxItems: 4,
          items: SNIPPET_ITEM_SCHEMA,
        },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "propose_change",
    description:
      "Propose a draft intent change against a contract's current activeVersionId. Supports both API_CONTRACT (ContractDocument) and REQUIREMENT (RequirementDocument) intents.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["contractId", "baseVersionId", "proposedBody", "reason"],
      properties: {
        contractId: { type: "string", minLength: 1, maxLength: 128 },
        baseVersionId: { type: "string", minLength: 1, maxLength: 128 },
        title: { type: "string", minLength: 1, maxLength: 200 },
        reason: { type: "string", minLength: 1, maxLength: 2000 },
        proposedBody: {
          description: "Target intent body: either API_CONTRACT ContractDocument or REQUIREMENT RequirementDocument.",
          oneOf: [API_CONTRACT_BODY_SCHEMA, REQUIREMENT_BODY_SCHEMA],
        },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "analyze_change",
    description:
      "Run hybrid impact analysis on a draft/analyzed change proposal (proposer only). Produces verified task findings without approving or activating the change.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["changeId", "expectedRevision"],
      properties: {
        changeId: { type: "string", minLength: 1, maxLength: 128 },
        expectedRevision: { type: "integer", minimum: 1 },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "get_inbox",
    description:
      "Pure read of the authenticated agent's assigned change inbox items. NEVER flips pending items to acknowledged or emits audit events.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
      },
    },
  },
  {
    name: "acknowledge_intent",
    description:
      "Record an explicit version-specific acknowledgement for an intent/contract so this agent's Context Drift status transitions to SYNCED.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["intentId", "version"],
      properties: {
        intentId: { type: "string", minLength: 1, maxLength: 128 },
        version: { type: "integer", minimum: 1 },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "submit_handshake",
    description:
      "Submit a Semantic Handshake for an acknowledged inbox recipient: restate understoodIntent, affectedTasks, plannedChanges, concerns, and responseStatus (ACCEPTED | NEEDS_CLARIFICATION | OBJECTED).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["recipientId", "expectedRevision", "understoodIntent", "responseStatus"],
      properties: {
        recipientId: { type: "string", minLength: 1, maxLength: 128 },
        expectedRevision: { type: "integer", minimum: 1 },
        understoodIntent: { type: "string", minLength: 1, maxLength: 4000 },
        affectedTasks: {
          type: "array",
          maxItems: 50,
          items: { type: "string", minLength: 1, maxLength: 200 },
        },
        plannedChanges: {
          type: "array",
          maxItems: 50,
          items: { type: "string", minLength: 1, maxLength: 500 },
        },
        concerns: {
          type: "array",
          maxItems: 50,
          items: { type: "string", minLength: 1, maxLength: 500 },
        },
        responseStatus: {
          type: "string",
          enum: ["ACCEPTED", "NEEDS_CLARIFICATION", "OBJECTED"],
        },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "respond_to_change",
    description:
      "Transition the authenticated agent's inbox recipient status using an explicit action: acknowledge, start, block (requires reason), or resume.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["recipientId", "action", "expectedRevision"],
      properties: {
        recipientId: { type: "string", minLength: 1, maxLength: 128 },
        action: { type: "string", enum: ["acknowledge", "start", "block", "resume"] },
        expectedRevision: { type: "integer", minimum: 1 },
        reason: {
          type: "string",
          minLength: 1,
          maxLength: 2000,
          description: "Required when action is 'block'.",
        },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "report_completion",
    description:
      "Submit an adaptation or not_applicable completion report for an inbox recipient. Sets status to 'reported' with server-computed reportHash (owner confirmation is required separately).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["recipientId", "expectedRevision", "resolution", "summary"],
      properties: {
        recipientId: { type: "string", minLength: 1, maxLength: 128 },
        expectedRevision: { type: "integer", minimum: 1 },
        targetContractVersionId: { type: "string", minLength: 1, maxLength: 128 },
        resolution: { type: "string", enum: ["adapted", "not_applicable"] },
        summary: { type: "string", minLength: 1, maxLength: 4000 },
        changedPaths: {
          type: "array",
          maxItems: 100,
          items: { type: "string", minLength: 1, maxLength: 500 },
        },
        commitRef: { type: "string", minLength: 1, maxLength: 128 },
        testCommand: { type: "string", minLength: 1, maxLength: 500 },
        testOutputExcerpt: { type: "string", maxLength: 4000 },
        limitations: {
          type: "array",
          maxItems: 50,
          items: { type: "string", minLength: 1, maxLength: 500 },
        },
        idempotencyKey: IDEMPOTENCY_KEY_PROP,
      },
    },
  },
  {
    name: "get_change",
    description:
      "Pure read. Returns full ChangeDetail (change proposal, latest impact analysis, recipients, and change-scoped audit events) within the authenticated project.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["changeId"],
      properties: {
        changeId: { type: "string", minLength: 1, maxLength: 128 },
      },
    },
  },
  {
    name: "get_updates",
    description:
      "Pure read. Fetches incremental project audit events strictly after afterCursor using monotonic event_seq.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        afterCursor: {
          oneOf: [
            { type: "string", pattern: "^[0-9]+$" },
            { type: "integer", minimum: 0 },
          ],
          default: "0",
          description: "Monotonic event_seq cursor; returns events with seq > afterCursor.",
        },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
      },
    },
  },
];

export const AGENT_TOOL_MAP: ReadonlyMap<string, McpToolDefinition> = new Map(
  MCP_AGENT_TOOLS.map((tool) => [tool.name, tool]),
);

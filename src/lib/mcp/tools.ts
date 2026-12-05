/** MCP-compatible tool definitions (name / description / JSON Schema inputSchema). */
export interface McpToolDefinition {
  name: McpToolName;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export type McpToolName =
  | "register_agent"
  | "get_context"
  | "register_task"
  | "propose_change"
  | "get_inbox"
  | "respond_to_change"
  | "report_completion";

const ROLE_ENUM = ["frontend", "backend", "database", "auth", "testing"];
const s = (description: string) => ({ type: "string", description });
const arr = (description: string) => ({ type: "array", items: { type: "string" }, description });

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "register_agent",
    title: "Register Agent",
    description: "Register an AI coding agent (or a human builder) with its role, owned paths and keywords so it receives impact notifications.",
    inputSchema: {
      type: "object",
      properties: {
        name: s("Display name, e.g. 'Payments AI'"),
        role: { type: "string", enum: ROLE_ENUM, description: "Agent role" },
        owner: s("Human owner"),
        subscribedPaths: arr("Paths this agent owns"),
        keywords: arr("Domain keywords (Korean or English)"),
      },
      required: ["name", "role"],
    },
  },
  {
    name: "get_context",
    title: "Get Shared Context",
    description: "Return Shared Memory (decisions, API contracts) plus the caller's tasks and unread inbox count. Call before starting work.",
    inputSchema: { type: "object", properties: { agentId: s("Calling agent id, e.g. agent-fe") } },
  },
  {
    name: "register_task",
    title: "Register Task",
    description: "Declare the task an agent is working on so future changes can be matched against it.",
    inputSchema: {
      type: "object",
      properties: {
        agentId: s("Owning agent id"),
        title: s("Task title"),
        module: s("Module or file area"),
        keywords: arr("Keywords used for impact matching"),
        dependencies: arr("Contract ids this task depends on"),
      },
      required: ["agentId", "title"],
    },
  },
  {
    name: "propose_change",
    title: "Propose Change",
    description: "Propose an API contract / product policy / shared decision change. Runs the Impact Engine (Gemini when configured, deterministic hybrid otherwise) and routes inbox items to affected agents.",
    inputSchema: {
      type: "object",
      properties: {
        title: s("Change title"),
        authorAgentId: s("Proposing agent id"),
        category: { type: "string", enum: ["api_contract", "product_policy", "shared_decision"] },
        rationale: s("Why the change is needed"),
        targetContractId: s("Contract id, e.g. contract-user-api"),
        beforeSpec: s("Spec before (JSON or natural language)"),
        afterSpec: s("Spec after (JSON or natural language)"),
      },
      required: ["title", "afterSpec"],
    },
  },
  {
    name: "get_inbox",
    title: "Get Inbox",
    description: "List change requests routed to an agent, with checklist and suggested patch.",
    inputSchema: {
      type: "object",
      properties: {
        agentId: s("Agent id; omit to list all"),
        status: { type: "string", enum: ["unread", "accepted", "disputed", "completed"] },
      },
    },
  },
  {
    name: "respond_to_change",
    title: "Respond To Change",
    description: "Accept or dispute a routed change request, optionally with a comment.",
    inputSchema: {
      type: "object",
      properties: {
        inboxItemId: s("Inbox item id"),
        response: { type: "string", enum: ["accept", "dispute"] },
        comment: s("Reason or note"),
      },
      required: ["inboxItemId", "response"],
    },
  },
  {
    name: "report_completion",
    title: "Report Completion",
    description: "Report that the requested fix is done and verified. When every item of a proposal is completed, the proposal becomes ready for human approval.",
    inputSchema: {
      type: "object",
      properties: {
        inboxItemId: s("Inbox item id"),
        verificationReport: s("What was changed and how it was verified"),
      },
      required: ["inboxItemId"],
    },
  },
];

export const MCP_TOOL_NAMES = MCP_TOOLS.map((t) => t.name);

export function isToolName(name: unknown): name is McpToolName {
  return typeof name === "string" && (MCP_TOOL_NAMES as string[]).includes(name);
}

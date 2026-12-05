/**
 * Project, Session, Agent, Task, Contract & Audit Event Services (CG-06 / INV-01 / INV-09).
 *
 * Shared identically by REST (`/api/v1`) and MCP (`/api/mcp`).
 * All reads are pure (no state mutation, no audit events).
 */

import { randomUUID } from "node:crypto";
import {
  canonicalHash,
  DomainError,
  hashSnippetText,
  type AgentView,
  type ApprovalPolicy,
  type AuthContext,
  type ContractReference,
  type ContractVersion,
  type ContractView,
  type DemoSessionBootstrap,
  type EventDTO,
  type ProjectSnapshot,
  type SourceSnippet,
  type TaskSnapshot,
  type TeamProjectBootstrap,
} from "@/domain";
import {
  assertSameProject,
  hashToken,
  requireAgent,
  requireOwner,
  timingSafeEqualHex,
} from "@/server/auth";
import { enforceSnippetLimits } from "@/server/analysis-prototype";
import {
  appendAuditEvent,
  bootstrapDemoSession,
  bootstrapTeamProject,
  findAgentById,
  findContractById,
  findCredentialByTokenHash,
  findTaskById,
  getApprovedChangeForContract,
  getProjectStateForAuth,
  loadProjectState,
  mutateProject,
  toEventDTO,
  toProjectSnapshot,
  withIdempotentProjectMutation,
  type BootstrapTeamProjectOptions,
} from "@/server/repositories";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

// ---------------------------------------------------------------------------
// Demo & Dev Bootstrap + Owner Session Connect
// ---------------------------------------------------------------------------

export function assertDemoEnabled(): void {
  if (process.env.DEMO_ENABLED === "false") {
    throw new DomainError(
      403,
      "FORBIDDEN",
      "Demo and development bootstrap endpoints are disabled in this environment.",
      false,
    );
  }
}

export interface CreateDemoSessionInput {
  scenarioKey?: string | null;
  approvalPolicy?: ApprovalPolicy;
}

export async function createDemoSession(
  input: CreateDemoSessionInput = {},
): Promise<DemoSessionBootstrap> {
  assertDemoEnabled();
  const bootstrap = await bootstrapDemoSession(input.scenarioKey, {
    approvalPolicy: input.approvalPolicy,
  });

  await mutateProject(bootstrap.projectId, (state) => {
    appendAuditEvent(state, {
      actorId: "owner",
      entityType: "project",
      entityId: state.project.id,
      eventType: "demo_session_created",
      payload: {
        scenarioKey: bootstrap.scenarioKey,
        approvalPolicy: state.project.approvalPolicy,
      },
      target: state.project.id,
      result: `demo:${bootstrap.scenarioKey}`,
      simulated: false,
    });
  });

  return bootstrap;
}

export async function bootstrapDevProject(
  input: BootstrapTeamProjectOptions = {},
): Promise<TeamProjectBootstrap> {
  assertDemoEnabled();
  const bootstrap = await bootstrapTeamProject(input);

  await mutateProject(bootstrap.projectId, (state) => {
    appendAuditEvent(state, {
      actorId: "owner",
      entityType: "project",
      entityId: state.project.id,
      eventType: "project_bootstrapped",
      payload: {
        agentCount: state.agents.length,
        contractCount: state.contracts.length,
      },
      target: state.project.id,
      result: `agents:${state.agents.length}`,
      simulated: false,
    });
  });

  return bootstrap;
}

export interface ConnectOwnerSessionResult {
  projectId: string;
  actorId: string;
  role: "owner";
  demo: boolean;
  snapshot: ProjectSnapshot;
}

export async function connectOwnerSession(rawToken: string): Promise<ConnectOwnerSessionResult> {
  const token = rawToken.trim();
  if (!token) {
    throw new DomainError(400, "INVALID_INPUT", "Owner token is required.", false, {
      field: "token",
    });
  }

  const tokenHash = hashToken(token);
  const resolved = await findCredentialByTokenHash(tokenHash);
  if (!resolved || !timingSafeEqualHex(resolved.credential.tokenHash, tokenHash)) {
    throw new DomainError(401, "UNAUTHENTICATED", "Invalid or unknown owner token.", false);
  }

  const { credential, project } = resolved;
  const now = Date.now();
  if (credential.revokedAt !== null) {
    throw new DomainError(401, "UNAUTHENTICATED", "Token has been revoked.", false);
  }
  if (credential.expiresAt !== null && Date.parse(credential.expiresAt) <= now) {
    throw new DomainError(401, "UNAUTHENTICATED", "Token has expired.", false);
  }
  if (project.expiresAt !== null && Date.parse(project.expiresAt) <= now) {
    throw new DomainError(401, "UNAUTHENTICATED", "Project session has expired.", false);
  }
  if (credential.role !== "owner") {
    throw new DomainError(
      403,
      "FORBIDDEN",
      "Only project owner tokens can connect to a web session.",
      false,
    );
  }

  const state = await loadProjectState(project.id);
  if (!state) {
    throw new DomainError(404, "NOT_FOUND", "Project not found.", false);
  }

  return {
    projectId: project.id,
    actorId: credential.actorId,
    role: "owner",
    demo: project.demo,
    snapshot: toProjectSnapshot(state),
  };
}

// ---------------------------------------------------------------------------
// Project Context & Settings
// ---------------------------------------------------------------------------

/** Pure read: returns current project snapshot (INV-05). */
export async function getProjectContext(
  ctx: AuthContext,
  projectId?: string,
): Promise<ProjectSnapshot> {
  if (projectId !== undefined) {
    assertSameProject(ctx, projectId);
  }
  const state = await getProjectStateForAuth(ctx);
  return toProjectSnapshot(state);
}

export async function updateApprovalPolicy(
  ctx: AuthContext,
  projectId: string,
  approvalPolicy: ApprovalPolicy,
  idempotencyKey?: string | null,
): Promise<{ projectId: string; approvalPolicy: ApprovalPolicy }> {
  requireOwner(ctx);
  assertSameProject(ctx, projectId);

  if (approvalPolicy !== "manual" && approvalPolicy !== "auto") {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      'approvalPolicy must be either "manual" or "auto".',
      false,
      { field: "approvalPolicy" },
    );
  }

  const requestHash = canonicalHash({ projectId, approvalPolicy });
  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: "update_approval_policy",
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const prev = state.project.approvalPolicy;
      state.project.approvalPolicy = approvalPolicy;
      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "project",
        entityId: state.project.id,
        eventType: "approval_policy_updated",
        payload: { before: prev, after: approvalPolicy },
        target: state.project.id,
        result: `${prev} -> ${approvalPolicy}`,
        simulated: false,
      });
      return {
        resultRef: state.project.id,
        data: { projectId: state.project.id, approvalPolicy },
      };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Agent Registration
// ---------------------------------------------------------------------------

export interface RegisterAgentInput {
  displayName: string;
  program?: string | null;
  scope?: string;
  capabilities?: string[];
}

export async function registerAgent(
  ctx: AuthContext,
  input: RegisterAgentInput,
  idempotencyKey?: string | null,
): Promise<AgentView> {
  const agentCtx = requireAgent(ctx);
  const displayName = input.displayName.trim();
  if (!displayName) {
    throw new DomainError(400, "INVALID_INPUT", "displayName is required.", false, {
      field: "displayName",
    });
  }

  const program = input.program?.trim() || "mcp";
  const scope = input.scope?.trim() || input.capabilities?.filter(Boolean).join(", ") || "";
  const requestHash = canonicalHash({
    agentId: agentCtx.agentId,
    displayName,
    program,
    scope,
    capabilities: input.capabilities ?? [],
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: agentCtx.projectId,
    actorId: agentCtx.actorId,
    operation: "register_agent",
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const now = new Date().toISOString();
      let agent = findAgentById(state, agentCtx.agentId);
      if (agent) {
        agent.displayName = displayName;
        agent.program = program;
        if (scope) agent.scope = scope;
        agent.demoRole = false;
        agent.lastExplicitActivityAt = now;
      } else {
        agent = {
          id: agentCtx.agentId,
          displayName,
          scope: scope || "Registered agent",
          program,
          demoRole: false,
          lastExplicitActivityAt: now,
        };
        state.agents.push(agent);
      }

      appendAuditEvent(state, {
        actorId: agentCtx.actorId,
        entityType: "agent",
        entityId: agent.id,
        eventType: "agent_registered",
        payload: { displayName: agent.displayName, program: agent.program, scope: agent.scope },
        target: agent.id,
        result: `${agent.displayName} (${agent.program ?? "mcp"})`,
        simulated: false,
      });

      return { resultRef: agent.id, data: structuredClone(agent) };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Task Registration & Update (`context_revision++`)
// ---------------------------------------------------------------------------

export interface SnippetInput {
  id?: string;
  path: string;
  text: string;
}

export interface UpsertTaskInput {
  taskId?: string;
  expectedRevision?: number;
  ownerAgentId?: string;
  title: string;
  description?: string;
  referencesDeclared?: boolean;
  contractRefs?: ContractReference[];
  snippets?: SnippetInput[];
}

function normalizeTaskSnippets(snippets: SnippetInput[] | undefined, capturedAt: string): SourceSnippet[] {
  const list = snippets ?? [];
  enforceSnippetLimits(list);

  return list.map((s, idx) => {
    const filePath = s.path.trim();
    if (!filePath) {
      throw new DomainError(400, "INVALID_INPUT", `Snippet #${idx + 1} requires a non-empty path.`, false, {
        field: `snippets[${idx}].path`,
      });
    }
    const { text, sha256 } = hashSnippetText(s.text);
    return {
      id: s.id?.trim() || newId("snip"),
      path: filePath,
      text,
      sha256,
      capturedAt,
    };
  });
}

function normalizeContractRefs(refs: ContractReference[] | undefined): ContractReference[] {
  if (!refs) return [];
  return refs.map((r, idx) => {
    const contractId = r.contractId.trim();
    if (!contractId) {
      throw new DomainError(400, "INVALID_INPUT", `contractRefs[${idx}].contractId is required.`, false, {
        field: `contractRefs[${idx}].contractId`,
      });
    }
    if (r.role !== "producer" && r.role !== "consumer") {
      throw new DomainError(400, "INVALID_INPUT", `contractRefs[${idx}].role must be producer or consumer.`, false, {
        field: `contractRefs[${idx}].role`,
      });
    }
    return {
      contractId,
      role: r.role,
      selectors: Array.isArray(r.selectors)
        ? r.selectors.map((s) => String(s).trim()).filter(Boolean)
        : [],
    };
  });
}

export async function createTask(
  ctx: AuthContext,
  input: Omit<UpsertTaskInput, "taskId" | "expectedRevision">,
  idempotencyKey?: string | null,
): Promise<TaskSnapshot> {
  const title = input.title.trim();
  if (!title) {
    throw new DomainError(400, "INVALID_INPUT", "Task title is required.", false, {
      field: "title",
    });
  }

  const description = (input.description ?? "").trim();
  const normalizedRefs = normalizeContractRefs(input.contractRefs);
  const now = new Date().toISOString();
  const normalizedSnippets = normalizeTaskSnippets(input.snippets, now);
  const referencesDeclared =
    input.referencesDeclared !== undefined ? Boolean(input.referencesDeclared) : normalizedRefs.length > 0;

  const requestHash = canonicalHash({
    op: "create_task",
    ownerAgentId: ctx.role === "agent" ? ctx.agentId : input.ownerAgentId ?? null,
    title,
    description,
    referencesDeclared,
    contractRefs: normalizedRefs,
    snippets: normalizedSnippets.map((s) => ({ id: s.id, path: s.path, sha256: s.sha256 })),
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: "create_task",
    idempotencyKey,
    requestHash,
    execute: (state) => {
      // INV-09: agents ALWAYS own tasks under their server-resolved agentId
      let ownerAgentId: string;
      if (ctx.role === "agent" && ctx.agentId) {
        ownerAgentId = ctx.agentId;
      } else {
        const candidate = input.ownerAgentId?.trim() || state.agents[0]?.id || "owner";
        if (input.ownerAgentId && !findAgentById(state, candidate)) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `Unknown ownerAgentId "${candidate}" in this project.`,
            false,
            { field: "ownerAgentId" },
          );
        }
        ownerAgentId = candidate;
      }

      const task: TaskSnapshot = {
        id: newId("task"),
        ownerAgentId,
        title,
        description,
        revision: 1,
        referencesDeclared,
        contractRefs: normalizedRefs,
        snippets: normalizedSnippets,
      };
      state.tasks.push(task);
      state.project.contextRevision += 1;

      const ownerAgent = findAgentById(state, ownerAgentId);
      if (ownerAgent && ctx.role === "agent") {
        ownerAgent.lastExplicitActivityAt = now;
      }

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "task",
        entityId: task.id,
        eventType: "task_created",
        payload: {
          ownerAgentId,
          title: task.title,
          snippetCount: task.snippets.length,
          contextRevision: state.project.contextRevision,
        },
        target: task.id,
        result: `${task.title} (rev 1)`,
        simulated: false,
      });

      return { resultRef: task.id, data: structuredClone(task) };
    },
  });

  return data;
}

export interface UpdateTaskInput {
  expectedRevision: number;
  title?: string;
  description?: string;
  referencesDeclared?: boolean;
  contractRefs?: ContractReference[];
  snippets?: SnippetInput[];
}

export async function updateTask(
  ctx: AuthContext,
  taskId: string,
  input: UpdateTaskInput,
  idempotencyKey?: string | null,
): Promise<TaskSnapshot> {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }

  const now = new Date().toISOString();
  const normalizedRefs =
    input.contractRefs !== undefined ? normalizeContractRefs(input.contractRefs) : undefined;
  const normalizedSnippets =
    input.snippets !== undefined ? normalizeTaskSnippets(input.snippets, now) : undefined;

  const requestHash = canonicalHash({
    op: "update_task",
    taskId,
    expectedRevision: input.expectedRevision,
    title: input.title,
    description: input.description,
    referencesDeclared: input.referencesDeclared,
    contractRefs: normalizedRefs,
    snippets: normalizedSnippets?.map((s) => ({ id: s.id, path: s.path, sha256: s.sha256 })),
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `update_task:${taskId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const task = findTaskById(state, taskId);
      if (!task) {
        throw new DomainError(404, "NOT_FOUND", "Task not found.", false);
      }
      if (ctx.role !== "owner" && task.ownerAgentId !== ctx.agentId) {
        throw new DomainError(
          403,
          "FORBIDDEN",
          "Only the owning agent or project owner can update this task.",
          false,
        );
      }
      if (task.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Task revision mismatch (expected ${input.expectedRevision}, actual ${task.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: task.revision },
        );
      }

      if (input.title !== undefined) {
        const t = input.title.trim();
        if (!t) {
          throw new DomainError(400, "INVALID_INPUT", "Task title cannot be empty.", false, {
            field: "title",
          });
        }
        task.title = t;
      }
      if (input.description !== undefined) {
        task.description = input.description.trim();
      }
      if (normalizedRefs !== undefined) {
        task.contractRefs = normalizedRefs;
      }
      if (normalizedSnippets !== undefined) {
        task.snippets = normalizedSnippets;
      }
      if (input.referencesDeclared !== undefined) {
        task.referencesDeclared = Boolean(input.referencesDeclared);
      } else if (normalizedRefs !== undefined && normalizedRefs.length > 0) {
        task.referencesDeclared = true;
      }

      task.revision += 1;
      state.project.contextRevision += 1;

      if (ctx.role === "agent" && ctx.agentId) {
        const agent = findAgentById(state, ctx.agentId);
        if (agent) agent.lastExplicitActivityAt = now;
      }

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "task",
        entityId: task.id,
        eventType: "task_updated",
        payload: {
          revision: task.revision,
          contextRevision: state.project.contextRevision,
        },
        target: task.id,
        result: `${task.title} (rev ${task.revision})`,
        simulated: false,
      });

      return { resultRef: task.id, data: structuredClone(task) };
    },
  });

  return data;
}

/** Unified upsert for MCP `register_task` (creates when `taskId` omitted, updates otherwise). */
export async function upsertTask(
  ctx: AuthContext,
  input: UpsertTaskInput,
  idempotencyKey?: string | null,
): Promise<TaskSnapshot> {
  if (input.taskId?.trim()) {
    if (input.expectedRevision === undefined) {
      throw new DomainError(
        400,
        "INVALID_INPUT",
        "expectedRevision is required when updating an existing task.",
        false,
        { field: "expectedRevision" },
      );
    }
    return updateTask(
      ctx,
      input.taskId.trim(),
      {
        expectedRevision: input.expectedRevision,
        title: input.title,
        description: input.description,
        referencesDeclared: input.referencesDeclared,
        contractRefs: input.contractRefs,
        snippets: input.snippets,
      },
      idempotencyKey,
    );
  }
  return createTask(ctx, input, idempotencyKey);
}

// ---------------------------------------------------------------------------
// Contract Read & Audit Event Feed
// ---------------------------------------------------------------------------

export interface ContractDetailView extends ContractView {
  activeVersion: ContractVersion | null;
  candidateVersion: ContractVersion | null;
  approvedChangeId: string | null;
}

/** Pure read: returns contract with active version, candidate version (if approved), and version history. */
export async function getContract(
  ctx: AuthContext,
  contractId: string,
): Promise<ContractDetailView> {
  const state = await getProjectStateForAuth(ctx);
  const contract = findContractById(state, contractId);
  if (!contract) {
    throw new DomainError(404, "NOT_FOUND", "Contract not found.", false);
  }

  const activeVersion = contract.versions.find((v) => v.id === contract.activeVersionId) ?? null;
  const approvedChange = getApprovedChangeForContract(state, contract.id);
  const candidateVersion = approvedChange?.approvedVersionId
    ? contract.versions.find((v) => v.id === approvedChange.approvedVersionId) ?? null
    : null;

  return {
    ...structuredClone(contract),
    activeVersion: activeVersion ? structuredClone(activeVersion) : null,
    candidateVersion: candidateVersion ? structuredClone(candidateVersion) : null,
    approvedChangeId: approvedChange?.id ?? null,
  };
}

export interface GetEventsResult {
  events: EventDTO[];
  nextCursor: string;
  hasMore: boolean;
}

/** Pure read: returns monotonic `event_seq > afterCursor` ascending with `nextCursor` & `hasMore`. */
export async function getEvents(
  ctx: AuthContext,
  options: { afterCursor?: string | number | null; limit?: number | null } = {},
): Promise<GetEventsResult> {
  const rawCursor = options.afterCursor ?? "0";
  const parsedCursor = typeof rawCursor === "number" ? rawCursor : Number.parseInt(String(rawCursor), 10);
  if (!Number.isFinite(parsedCursor) || parsedCursor < 0) {
    throw new DomainError(400, "INVALID_INPUT", "afterCursor must be a non-negative integer.", false, {
      field: "afterCursor",
    });
  }

  const rawLimit = options.limit ?? 50;
  const limit = Math.max(1, Math.min(200, Math.floor(Number(rawLimit) || 50)));

  const state = await getProjectStateForAuth(ctx);
  const filtered = state.auditEvents
    .filter((e) => e.eventSeq > parsedCursor)
    .sort((a, b) => a.eventSeq - b.eventSeq);

  const hasMore = filtered.length > limit;
  const slice = filtered.slice(0, limit);
  const events = slice.map(toEventDTO);
  const nextCursor = slice.length > 0 ? String(slice[slice.length - 1].eventSeq) : String(parsedCursor);

  return { events, nextCursor, hasMore };
}

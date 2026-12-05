/**
 * Recipient Inbox, Context Ack / Drift, Semantic Handshake, Report & Owner Verification Services
 * (CG-08 / INV-01 / INV-04 / INV-05 / INV-09).
 *
 * Key Invariants Enforced:
 * - `INV-04`: `reportCompletion` sets `reported` + server `reportHash` and invalidates any
 *   prior `confirmed` status; `confirmReport` requires owner role + exact `reportHash` match.
 * - `INV-05`: `getInbox` is a PURE READ — never mutates status, `acknowledgedAt`,
 *   `acknowledgedVersion`, or emits audit events.
 * - `INV-09`: `confirmReport`, `requestChanges`, and `resolveHandshake` are strictly owner-only;
 *   `respondToChange`, `reportCompletion`, and `submitHandshake` are strictly bound to the
 *   recipient's authenticated `ctx.agentId`.
 */

import { randomUUID } from "node:crypto";
import {
  canonicalHash,
  DomainError,
  type ActivitySource,
  type AuthContext,
  type ContextAck,
  type DecidedBy,
  type DriftState,
  type HandshakeDTO,
  type HandshakeStatus,
  type ProjectState,
  type RecipientDTO,
  type ReportResolution,
  type RespondAction,
} from "@/domain";
import { requireAgent, requireOwner } from "@/server/auth";
import { evaluateHandshakeAlignment } from "@/server/analysis-prototype";
import {
  appendAuditEvent,
  findAgentById,
  findAnalysisById,
  findChangeById,
  findContractById,
  findRecipientById,
  getProjectStateForAuth,
  withIdempotentProjectMutation,
} from "@/server/repositories";
import {
  applyActivationInState,
  computeActivationReadinessFromState,
  handshakeRequiresHuman,
} from "./change-service";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function resolveCandidateVersionNumber(state: ProjectState, changeId: string): number {
  const change = findChangeById(state, changeId);
  if (!change) return 0;
  const contract = findContractById(state, change.contractId);
  if (!contract) return 0;
  const ver = contract.versions.find((v) => v.id === change.approvedVersionId);
  return ver?.version ?? 0;
}

function recordExplicitContextAck(
  state: ProjectState,
  agentId: string,
  intentId: string,
  version: number,
  source: ActivitySource,
  now: string,
): ContextAck {
  const ack: ContextAck = {
    agentId,
    intentId,
    acknowledgedVersion: version,
    acknowledgedAt: now,
    source,
  };
  state.acknowledgements.push(ack);
  return ack;
}

export interface DriftSummary {
  agentId: string;
  intentId: string;
  state: DriftState;
  acknowledgedVersion: number | null;
  latestVersion: number;
  activeVersion: number;
  latestIsCandidate: boolean;
}

export function computeDriftForAgentIntent(
  state: ProjectState,
  agentId: string,
  intentId: string,
): DriftSummary {
  const contract = findContractById(state, intentId);
  if (!contract) {
    throw new DomainError(404, "NOT_FOUND", "Intent/contract not found.", false);
  }
  const active = contract.versions.find((v) => v.id === contract.activeVersionId);
  const validVersions = contract.versions.filter((v) => {
    if (v.id === contract.activeVersionId || !v.createdByChangeId) return true;
    const status = findChangeById(state, v.createdByChangeId)?.status;
    return status === "approved" || status === "activated";
  });
  const latest = validVersions.reduce(
    (best, v) => (v.version > best.version ? v : best),
    active ?? validVersions[0],
  );
  const latestVersion = latest?.version ?? 1;
  const activeVersion = active?.version ?? latestVersion;
  const latestIsCandidate = Boolean(latest && latest.id !== contract.activeVersionId);

  const acks = state.acknowledgements.filter(
    (a) => a.agentId === agentId && a.intentId === intentId,
  );
  const highestAck = acks.reduce<ContextAck | null>(
    (best, a) => (!best || a.acknowledgedVersion > best.acknowledgedVersion ? a : best),
    null,
  );

  const driftState: DriftState = !highestAck
    ? "UNKNOWN"
    : highestAck.acknowledgedVersion >= latestVersion
      ? "SYNCED"
      : "STALE";

  return {
    agentId,
    intentId,
    state: driftState,
    acknowledgedVersion: highestAck?.acknowledgedVersion ?? null,
    latestVersion,
    activeVersion,
    latestIsCandidate,
  };
}

// ---------------------------------------------------------------------------
// Inbox Read (PURE READ — INV-05)
// ---------------------------------------------------------------------------

export interface InboxItemView extends RecipientDTO {
  changeTitle: string;
  changeStatus: string;
  contractId: string;
  approvedVersionId: string | null;
  targetVersion: number;
}

export interface GetInboxResult {
  agentId: string;
  items: InboxItemView[];
  total: number;
}

/**
 * Pure read of the authenticated agent's inbox (`INV-05`).
 * NEVER mutates recipient status, timestamps, acknowledgements, or audit events.
 */
export async function getInbox(
  ctx: AuthContext,
  options: { limit?: number | null } = {},
): Promise<GetInboxResult> {
  const agentCtx = requireAgent(ctx);
  const limit = Math.max(1, Math.min(100, Math.floor(Number(options.limit) || 50)));

  const state = await getProjectStateForAuth(agentCtx);
  const mine = state.recipients
    .filter((r) => r.agentId === agentCtx.agentId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

  const items: InboxItemView[] = mine.slice(0, limit).map((r) => {
    const change = findChangeById(state, r.changeId);
    return {
      ...structuredClone(r),
      changeTitle: change?.title ?? "",
      changeStatus: change?.status ?? "unknown",
      contractId: change?.contractId ?? "",
      approvedVersionId: change?.approvedVersionId ?? null,
      targetVersion: resolveCandidateVersionNumber(state, r.changeId),
    };
  });

  return {
    agentId: agentCtx.agentId,
    items,
    total: mine.length,
  };
}

// ---------------------------------------------------------------------------
// Explicit Version-Specific Intent Acknowledgement (Context Drift)
// ---------------------------------------------------------------------------

export interface AcknowledgeIntentInput {
  intentId: string;
  version: number;
  source?: ActivitySource;
}

export async function acknowledgeIntent(
  ctx: AuthContext,
  input: AcknowledgeIntentInput,
  idempotencyKey?: string | null,
): Promise<{ acknowledgement: ContextAck; drift: DriftSummary }> {
  const agentCtx = requireAgent(ctx);
  const intentId = input.intentId.trim();
  if (!intentId || !Number.isInteger(input.version) || input.version < 1) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      "intentId and positive integer version are required.",
      false,
    );
  }

  const source: ActivitySource = input.source ?? "mcp";
  const requestHash = canonicalHash({
    op: "acknowledge_intent",
    agentId: agentCtx.agentId,
    intentId,
    version: input.version,
    source,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: agentCtx.projectId,
    actorId: agentCtx.actorId,
    operation: `ack_intent:${intentId}:v${input.version}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const contract = findContractById(state, intentId);
      if (!contract) {
        throw new DomainError(404, "NOT_FOUND", "Intent/contract not found.", false);
      }
      if (!contract.versions.some((v) => v.version === input.version)) {
        throw new DomainError(
          404,
          "NOT_FOUND",
          `Version v${input.version} not found for intent "${intentId}".`,
          false,
        );
      }

      const now = new Date().toISOString();
      const acknowledgement = recordExplicitContextAck(
        state,
        agentCtx.agentId,
        intentId,
        input.version,
        source,
        now,
      );

      const agent = findAgentById(state, agentCtx.agentId);
      if (agent) agent.lastExplicitActivityAt = now;

      const drift = computeDriftForAgentIntent(state, agentCtx.agentId, intentId);

      appendAuditEvent(state, {
        actorId: agentCtx.actorId,
        entityType: "intent",
        entityId: intentId,
        eventType: "intent_acknowledged",
        payload: {
          agentId: agentCtx.agentId,
          version: input.version,
          driftState: drift.state,
          source,
        },
        target: intentId,
        result: `v${input.version} (${drift.state})`,
        simulated: source === "browser_simulated",
      });

      return {
        resultRef: `${intentId}:v${input.version}`,
        data: { acknowledgement, drift },
      };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Respond To Change (`acknowledge | start | block | resume`)
// ---------------------------------------------------------------------------

const ALLOWED_TRANSITIONS: Record<RespondAction, { from: string[]; to: RecipientDTO["status"] }> = {
  acknowledge: { from: ["pending"], to: "acknowledged" },
  start: { from: ["acknowledged"], to: "in_progress" },
  block: { from: ["acknowledged", "in_progress"], to: "blocked" },
  resume: { from: ["blocked"], to: "in_progress" },
};

export interface RespondToChangeInput {
  action: RespondAction;
  expectedRevision: number;
  reason?: string;
  source?: ActivitySource;
}

export async function respondToChange(
  ctx: AuthContext,
  recipientId: string,
  input: RespondToChangeInput,
  idempotencyKey?: string | null,
): Promise<RecipientDTO> {
  const agentCtx = requireAgent(ctx);

  if (!ALLOWED_TRANSITIONS[input.action]) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `Unsupported respond action "${String(input.action)}".`,
      false,
      { field: "action", allowed: Object.keys(ALLOWED_TRANSITIONS) },
    );
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  if (input.action === "block" && !input.reason?.trim()) {
    throw new DomainError(400, "INVALID_INPUT", "A reason is required when blocking.", false, {
      field: "reason",
    });
  }

  const source: ActivitySource = input.source ?? "mcp";
  const requestHash = canonicalHash({
    op: "respond_to_change",
    recipientId,
    action: input.action,
    expectedRevision: input.expectedRevision,
    reason: input.reason?.trim() ?? null,
    source,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: agentCtx.projectId,
    actorId: agentCtx.actorId,
    operation: `respond:${recipientId}:${input.action}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const recipient = findRecipientById(state, recipientId);
      if (!recipient) {
        throw new DomainError(404, "NOT_FOUND", "Recipient not found.", false);
      }
      if (recipient.agentId !== agentCtx.agentId) {
        throw new DomainError(
          403,
          "FORBIDDEN",
          "You can only respond to inbox items assigned to your own agent.",
          false,
        );
      }

      const change = findChangeById(state, recipient.changeId);
      if (!change || change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "Responses are only permitted while the parent change is approved.",
          false,
          { changeStatus: change?.status ?? "missing" },
        );
      }
      if (recipient.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Recipient revision mismatch (expected ${input.expectedRevision}, actual ${recipient.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: recipient.revision },
        );
      }

      const rule = ALLOWED_TRANSITIONS[input.action];
      if (!rule.from.includes(recipient.status)) {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Action "${input.action}" is not allowed from status "${recipient.status}".`,
          false,
          { action: input.action, currentStatus: recipient.status, allowedFrom: rule.from },
        );
      }

      const now = new Date().toISOString();
      recipient.status = rule.to;
      recipient.revision += 1;

      if (input.action === "acknowledge") {
        const targetVer = resolveCandidateVersionNumber(state, recipient.changeId);
        recipient.acknowledgedAt = recipient.acknowledgedAt ?? now;
        if (targetVer > 0) {
          recipient.acknowledgedVersion = targetVer;
          recordExplicitContextAck(
            state,
            recipient.agentId,
            change.contractId,
            targetVer,
            source,
            now,
          );
        }
      } else if (input.action === "block") {
        recipient.blockedReason = input.reason?.trim() ?? "Blocked by agent";
      } else if (input.action === "resume") {
        recipient.blockedReason = null;
      }

      const agent = findAgentById(state, recipient.agentId);
      if (agent) agent.lastExplicitActivityAt = now;

      appendAuditEvent(state, {
        actorId: agentCtx.actorId,
        entityType: "recipient",
        entityId: recipient.id,
        eventType: `recipient_${input.action}`,
        payload: {
          changeId: recipient.changeId,
          status: recipient.status,
          reason: input.reason?.trim() ?? null,
          acknowledgedVersion: recipient.acknowledgedVersion ?? null,
          source,
        },
        target: recipient.id,
        result:
          input.action === "block"
            ? `blocked (${recipient.blockedReason})`
            : recipient.status,
        simulated: source === "browser_simulated",
      });

      return { resultRef: recipient.id, data: structuredClone(recipient) };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Semantic Handshake Submit & Owner Resolution
// ---------------------------------------------------------------------------

const VALID_HANDSHAKE_STATUSES = new Set<HandshakeStatus>([
  "ACCEPTED",
  "NEEDS_CLARIFICATION",
  "OBJECTED",
]);

export interface SubmitHandshakeInput {
  expectedRevision: number;
  understoodIntent: string;
  affectedTasks?: string[];
  plannedChanges?: string[];
  concerns?: string[];
  responseStatus: HandshakeStatus;
  source?: ActivitySource;
}

export async function submitHandshake(
  ctx: AuthContext,
  recipientId: string,
  input: SubmitHandshakeInput,
  idempotencyKey?: string | null,
): Promise<RecipientDTO> {
  const agentCtx = requireAgent(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const understoodIntent = input.understoodIntent.trim();
  if (!understoodIntent) {
    throw new DomainError(400, "INVALID_INPUT", "understoodIntent is required.", false, {
      field: "understoodIntent",
    });
  }
  if (!VALID_HANDSHAKE_STATUSES.has(input.responseStatus)) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      `Invalid handshake responseStatus "${String(input.responseStatus)}".`,
      false,
      { field: "responseStatus", allowed: Array.from(VALID_HANDSHAKE_STATUSES) },
    );
  }

  const source: ActivitySource = input.source ?? "mcp";
  const requestHash = canonicalHash({
    op: "submit_handshake",
    recipientId,
    expectedRevision: input.expectedRevision,
    understoodIntent,
    affectedTasks: input.affectedTasks ?? [],
    plannedChanges: input.plannedChanges ?? [],
    concerns: input.concerns ?? [],
    responseStatus: input.responseStatus,
    source,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: agentCtx.projectId,
    actorId: agentCtx.actorId,
    operation: `handshake:${recipientId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const recipient = findRecipientById(state, recipientId);
      if (!recipient) {
        throw new DomainError(404, "NOT_FOUND", "Recipient not found.", false);
      }
      if (recipient.agentId !== agentCtx.agentId) {
        throw new DomainError(
          403,
          "FORBIDDEN",
          "You can only submit a handshake for your own inbox item.",
          false,
        );
      }

      const change = findChangeById(state, recipient.changeId);
      if (!change || change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "Handshakes can only be submitted while the parent change is approved.",
          false,
        );
      }
      if (recipient.status === "pending") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "Recipient must explicitly acknowledge the change before submitting a handshake.",
          false,
        );
      }
      if (recipient.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Recipient revision mismatch (expected ${input.expectedRevision}, actual ${recipient.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: recipient.revision },
        );
      }

      const contract = findContractById(state, change.contractId);
      const baseVersion = contract?.versions.find((v) => v.id === change.baseVersionId);
      const analysis = change.latestAnalysisId
        ? findAnalysisById(state, change.latestAnalysisId)
        : undefined;

      const now = new Date().toISOString();
      const targetVersion = resolveCandidateVersionNumber(state, change.id);
      const alignment = evaluateHandshakeAlignment(
        change,
        {
          understoodIntent,
          concerns: input.concerns ?? [],
          responseStatus: input.responseStatus,
        },
        {
          baseBody: baseVersion?.body ?? null,
          diff: analysis?.diff,
        },
      );

      const handshake: HandshakeDTO = {
        id: newId("hs"),
        changeId: change.id,
        recipientId: recipient.id,
        agentId: recipient.agentId,
        targetVersion,
        understoodIntent,
        affectedTasks:
          input.affectedTasks && input.affectedTasks.length > 0
            ? input.affectedTasks.map((t) => t.trim()).filter(Boolean)
            : [...recipient.taskIds],
        plannedChanges: (input.plannedChanges ?? []).map((p) => p.trim()).filter(Boolean),
        concerns: (input.concerns ?? []).map((c) => c.trim()).filter(Boolean),
        responseStatus: input.responseStatus,
        submittedAt: now,
        source,
        alignment,
        humanResolution: null,
      };

      recipient.handshake = handshake;
      recipient.revision += 1;

      const agent = findAgentById(state, recipient.agentId);
      if (agent) agent.lastExplicitActivityAt = now;

      appendAuditEvent(state, {
        actorId: agentCtx.actorId,
        entityType: "handshake",
        entityId: handshake.id,
        eventType: "handshake_submitted",
        payload: {
          recipientId: recipient.id,
          changeId: change.id,
          responseStatus: handshake.responseStatus,
          alignmentVerdict: alignment.verdict,
          source,
        },
        target: recipient.id,
        result: `${handshake.responseStatus} · alignment:${alignment.verdict}`,
        simulated: source === "browser_simulated",
      });

      // If auto policy and recipient already reported adapted with clean aligned handshake
      maybeAutoConfirmAndActivate(state, recipient);

      return { resultRef: handshake.id, data: structuredClone(recipient) };
    },
  });

  return data;
}

export async function resolveHandshake(
  ctx: AuthContext,
  recipientId: string,
  input: { expectedRevision: number; note: string },
  idempotencyKey?: string | null,
): Promise<RecipientDTO> {
  requireOwner(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const note = input.note.trim();
  if (!note) {
    throw new DomainError(400, "INVALID_INPUT", "Resolution note is required.", false, {
      field: "note",
    });
  }

  const requestHash = canonicalHash({
    op: "resolve_handshake",
    recipientId,
    expectedRevision: input.expectedRevision,
    note,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `resolve_handshake:${recipientId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const recipient = findRecipientById(state, recipientId);
      if (!recipient) {
        throw new DomainError(404, "NOT_FOUND", "Recipient not found.", false);
      }
      if (recipient.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Recipient revision mismatch (expected ${input.expectedRevision}, actual ${recipient.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: recipient.revision },
        );
      }
      if (!recipient.handshake) {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "No handshake has been submitted for this recipient.",
          false,
        );
      }

      const now = new Date().toISOString();
      recipient.handshake = {
        ...recipient.handshake,
        humanResolution: { note, resolvedAt: now },
      };
      recipient.revision += 1;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "handshake",
        entityId: recipient.handshake.id,
        eventType: "handshake_resolved",
        payload: { recipientId: recipient.id, note },
        target: recipient.id,
        result: note,
        simulated: false,
      });

      return { resultRef: recipient.id, data: structuredClone(recipient) };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Auto-Policy Helper (Explicit `auto_policy` Audit Trail)
// ---------------------------------------------------------------------------

function maybeAutoConfirmAndActivate(state: ProjectState, recipient: RecipientDTO): void {
  if (state.project.approvalPolicy !== "auto") return;
  const change = findChangeById(state, recipient.changeId);
  if (!change || change.status !== "approved") return;
  if (recipient.status !== "reported" || !recipient.latestReport) return;
  if (recipient.latestReport.resolution !== "adapted") return;
  if (!recipient.latestReport.summary.trim()) return;

  // If a handshake exists and requires human review, do NOT auto-confirm!
  if (handshakeRequiresHuman(recipient.handshake)) return;

  const now = new Date().toISOString();
  recipient.status = "confirmed";
  recipient.revision += 1;
  recipient.confirmedReportHash = recipient.latestReport.reportHash;
  recipient.confirmedAt = now;
  recipient.confirmedBy = "auto_policy";
  recipient.reviewNote = "자동 정책: adapted 보고 확인";

  appendAuditEvent(state, {
    actorId: "auto_policy",
    entityType: "recipient",
    entityId: recipient.id,
    eventType: "recipient_confirmed",
    payload: {
      changeId: recipient.changeId,
      reportHash: recipient.latestReport.reportHash,
      confirmedBy: "auto_policy",
    },
    target: recipient.id,
    result: `auto_policy confirmed (${recipient.latestReport.reportHash.slice(0, 12)})`,
    simulated: false,
  });

  const readiness = computeActivationReadinessFromState(state, change);
  if (readiness.ready) {
    applyActivationInState(state, change, "auto_policy", "auto_policy");
  }
}

// ---------------------------------------------------------------------------
// Report Completion (`INV-04`), Owner Confirm (`INV-04`) & Request Changes
// ---------------------------------------------------------------------------

export interface ReportCompletionInput {
  expectedRevision: number;
  targetContractVersionId?: string | null;
  resolution: ReportResolution;
  summary: string;
  changedPaths?: string[];
  limitations?: string[];
  commitRef?: string | null;
  testCommand?: string | null;
  testOutputExcerpt?: string | null;
  simulated?: boolean;
}

export async function reportCompletion(
  ctx: AuthContext,
  recipientId: string,
  input: ReportCompletionInput,
  idempotencyKey?: string | null,
): Promise<RecipientDTO> {
  const agentCtx = requireAgent(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  if (input.resolution !== "adapted" && input.resolution !== "not_applicable") {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      'resolution must be "adapted" or "not_applicable".',
      false,
      { field: "resolution" },
    );
  }
  const summary = input.summary.trim();
  if (!summary) {
    throw new DomainError(400, "INVALID_INPUT", "Report summary is required.", false, {
      field: "summary",
    });
  }

  const changedPaths = (input.changedPaths ?? []).map((p) => p.trim()).filter(Boolean);
  const limitations = (input.limitations ?? []).map((l) => l.trim()).filter(Boolean);

  const requestHash = canonicalHash({
    op: "report_completion",
    recipientId,
    expectedRevision: input.expectedRevision,
    targetContractVersionId: input.targetContractVersionId ?? null,
    resolution: input.resolution,
    summary,
    changedPaths,
    limitations,
    commitRef: input.commitRef ?? null,
    testCommand: input.testCommand ?? null,
    testOutputExcerpt: input.testOutputExcerpt ?? null,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: agentCtx.projectId,
    actorId: agentCtx.actorId,
    operation: `report:${recipientId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const recipient = findRecipientById(state, recipientId);
      if (!recipient) {
        throw new DomainError(404, "NOT_FOUND", "Recipient not found.", false);
      }
      if (recipient.agentId !== agentCtx.agentId) {
        throw new DomainError(
          403,
          "FORBIDDEN",
          "You can only submit completion reports for your own inbox item.",
          false,
        );
      }

      const change = findChangeById(state, recipient.changeId);
      if (!change || change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "Completion reports can only be submitted while the parent change is approved.",
          false,
          { changeStatus: change?.status ?? "missing" },
        );
      }
      if (recipient.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Recipient revision mismatch (expected ${input.expectedRevision}, actual ${recipient.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: recipient.revision },
        );
      }
      if (recipient.status === "pending" || recipient.status === "blocked") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Cannot submit report from "${recipient.status}" status. Acknowledge or resume work first.`,
          false,
          { currentStatus: recipient.status },
        );
      }
      if (
        input.targetContractVersionId &&
        change.approvedVersionId &&
        input.targetContractVersionId !== change.approvedVersionId
      ) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          "targetContractVersionId does not match the change's approved candidate version.",
          false,
          {
            expectedTargetVersionId: change.approvedVersionId,
            received: input.targetContractVersionId,
          },
        );
      }

      const now = new Date().toISOString();
      const targetVersionId = input.targetContractVersionId ?? change.approvedVersionId ?? null;
      const reportHash = canonicalHash({
        recipientId: recipient.id,
        changeId: change.id,
        targetVersionId,
        resolution: input.resolution,
        summary,
        changedPaths,
        limitations,
        commitRef: input.commitRef?.trim() || null,
        testCommand: input.testCommand?.trim() || null,
        testOutputExcerpt: input.testOutputExcerpt?.trim() || null,
      });

      // INV-04: New report ALWAYS transitions to `reported` and invalidates prior confirmation
      recipient.status = "reported";
      recipient.revision += 1;
      recipient.latestReport = {
        reportHash,
        resolution: input.resolution,
        summary,
        changedPaths,
        limitations,
        submittedAt: now,
        simulated: Boolean(input.simulated),
        targetVersionId,
      };
      recipient.confirmedReportHash = null;
      recipient.confirmedAt = null;
      recipient.confirmedBy = undefined;

      const agent = findAgentById(state, recipient.agentId);
      if (agent) agent.lastExplicitActivityAt = now;

      appendAuditEvent(state, {
        actorId: agentCtx.actorId,
        entityType: "recipient",
        entityId: recipient.id,
        eventType: "recipient_reported",
        payload: {
          changeId: recipient.changeId,
          resolution: input.resolution,
          reportHash,
          targetVersionId,
          changedPathsCount: changedPaths.length,
        },
        target: recipient.id,
        result: `reported (${input.resolution}, hash ${reportHash.slice(0, 12)})`,
        simulated: Boolean(input.simulated),
      });

      // Auto-policy evaluation (only when project approvalPolicy === "auto")
      maybeAutoConfirmAndActivate(state, recipient);

      return { resultRef: reportHash, data: structuredClone(recipient) };
    },
  });

  return data;
}

export async function confirmReport(
  ctx: AuthContext,
  recipientId: string,
  input: { expectedRevision: number; reportHash: string; note?: string; decidedBy?: DecidedBy },
  idempotencyKey?: string | null,
): Promise<RecipientDTO> {
  requireOwner(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const reportHash = input.reportHash.trim();
  if (!reportHash) {
    throw new DomainError(400, "INVALID_INPUT", "reportHash is required to confirm a report.", false, {
      field: "reportHash",
    });
  }

  const requestHash = canonicalHash({
    op: "confirm_report",
    recipientId,
    expectedRevision: input.expectedRevision,
    reportHash,
    note: input.note?.trim() ?? null,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `confirm:${recipientId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const recipient = findRecipientById(state, recipientId);
      if (!recipient) {
        throw new DomainError(404, "NOT_FOUND", "Recipient not found.", false);
      }
      const change = findChangeById(state, recipient.changeId);
      if (!change || change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "Reports can only be confirmed while the parent change is approved.",
          false,
        );
      }
      if (recipient.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Recipient revision mismatch (expected ${input.expectedRevision}, actual ${recipient.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: recipient.revision },
        );
      }
      // INV-04: Exact report_hash match required
      if (recipient.status !== "reported" || !recipient.latestReport) {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Recipient must be in "reported" status to confirm (current: ${recipient.status}).`,
          false,
          { currentStatus: recipient.status },
        );
      }
      if (recipient.latestReport.reportHash !== reportHash) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          "reportHash does not match the recipient's latest submitted report. Review the latest report first.",
          true,
          { expectedReportHash: recipient.latestReport.reportHash, providedReportHash: reportHash },
        );
      }

      const now = new Date().toISOString();
      const confirmedBy: DecidedBy = input.decidedBy ?? "human";
      recipient.status = "confirmed";
      recipient.revision += 1;
      recipient.confirmedReportHash = reportHash;
      recipient.confirmedAt = now;
      recipient.confirmedBy = confirmedBy;
      recipient.reviewNote = input.note?.trim() || null;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "recipient",
        entityId: recipient.id,
        eventType: "recipient_confirmed",
        payload: {
          changeId: recipient.changeId,
          reportHash,
          confirmedBy,
          note: recipient.reviewNote,
        },
        target: recipient.id,
        result: `confirmed (${reportHash.slice(0, 12)})`,
        simulated: false,
      });

      if (state.project.approvalPolicy === "auto") {
        const readiness = computeActivationReadinessFromState(state, change);
        if (readiness.ready) {
          applyActivationInState(state, change, "auto_policy", "auto_policy");
        }
      }

      return { resultRef: reportHash, data: structuredClone(recipient) };
    },
  });

  return data;
}

export async function requestChanges(
  ctx: AuthContext,
  recipientId: string,
  input: { expectedRevision: number; reason: string },
  idempotencyKey?: string | null,
): Promise<RecipientDTO> {
  requireOwner(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainError(400, "INVALID_INPUT", "A reason/reviewNote is required when requesting changes.", false, {
      field: "reason",
    });
  }

  const requestHash = canonicalHash({
    op: "request_changes",
    recipientId,
    expectedRevision: input.expectedRevision,
    reason,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `request_changes:${recipientId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const recipient = findRecipientById(state, recipientId);
      if (!recipient) {
        throw new DomainError(404, "NOT_FOUND", "Recipient not found.", false);
      }
      const change = findChangeById(state, recipient.changeId);
      if (!change || change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          "Changes can only be requested while the parent change is approved.",
          false,
        );
      }
      if (recipient.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Recipient revision mismatch (expected ${input.expectedRevision}, actual ${recipient.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: recipient.revision },
        );
      }
      if (recipient.status !== "reported") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Changes can only be requested from "reported" status (current: ${recipient.status}).`,
          false,
          { currentStatus: recipient.status },
        );
      }

      recipient.status = "in_progress";
      recipient.revision += 1;
      recipient.reviewNote = reason;
      recipient.confirmedReportHash = null;
      recipient.confirmedAt = null;
      recipient.confirmedBy = undefined;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "recipient",
        entityId: recipient.id,
        eventType: "recipient_changes_requested",
        payload: { changeId: recipient.changeId, reason },
        target: recipient.id,
        result: `in_progress (${reason})`,
        simulated: false,
      });

      return { resultRef: recipient.id, data: structuredClone(recipient) };
    },
  });

  return data;
}

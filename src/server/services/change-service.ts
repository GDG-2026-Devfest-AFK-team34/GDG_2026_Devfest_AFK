/**
 * Change Lifecycle, Hybrid Impact Analysis, Approval & Activation Services
 * (CG-06 / CG-07 / INV-01 / INV-03 / INV-04 / INV-06 / INV-09 / INV-10).
 *
 * Key Invariants Enforced:
 * - `INV-03`: Approval creates an immutable candidate ContractVersion + pending recipients
 *   WITHOUT changing `contract.activeVersionId`.
 * - `INV-06`: AI failure records `analysis.state = "failed"` and surfaces a real error
 *   (never hidden behind fake success).
 * - `INV-09`: `approve`, `reject`, `activate` are strictly owner-only.
 * - `INV-10`: AI execution runs OUTSIDE `withProjectLock`; revision & proposalRevision are
 *   re-checked atomically before persisting analysis results.
 */

import { randomUUID } from "node:crypto";
import {
  canonicalHash,
  DomainError,
  isRequirementDocument,
  type ActivationReadiness,
  type AnalysisDTO,
  type AnalysisRecord,
  type AnalysisSnapshot,
  type AuthContext,
  type ChangeDetail,
  type ChangeDTO,
  type ContractVersion,
  type DecidedBy,
  type ExcludedFinding,
  type HandshakeDTO,
  type ImpactFinding,
  type IntentBody,
  type ProjectState,
  type RecipientDTO,
  type RecipientPlanItem,
} from "@/domain";
import { requireOwner } from "@/server/auth";
import {
  enforceAnalysisInputLimits,
  executeHybridAnalysisPipeline,
  validateIntentDocument,
} from "@/server/analysis-prototype";
import {
  appendAuditEvent,
  findAgentById,
  findAnalysisById,
  findChangeById,
  findContractById,
  findTaskById,
  getApprovedChangeForContract,
  getProjectStateForAuth,
  mutateProject,
  toEventDTO,
  withIdempotentProjectMutation,
} from "@/server/repositories";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function toAnalysisDTO(rec: AnalysisRecord): AnalysisDTO {
  return {
    id: rec.id,
    changeId: rec.changeId,
    state: rec.state,
    proposalRevision: rec.proposalRevision,
    summary: rec.summary,
    diff: structuredClone(rec.diff),
    findings: structuredClone(rec.findings),
    coverage: structuredClone(rec.coverage),
    engine: rec.engine,
    error: rec.error ? structuredClone(rec.error) : null,
    startedAt: rec.startedAt,
    finishedAt: rec.finishedAt,
  };
}

export function handshakeRequiresHuman(hs: HandshakeDTO | null | undefined): boolean {
  if (!hs || hs.humanResolution) return false;
  return hs.responseStatus !== "ACCEPTED" || hs.alignment?.verdict === "POSSIBLE_MISUNDERSTANDING";
}

export function buildChangeDetailFromState(state: ProjectState, changeId: string): ChangeDetail {
  const change = findChangeById(state, changeId);
  if (!change) {
    throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
  }

  const analysisRec = change.latestAnalysisId
    ? findAnalysisById(state, change.latestAnalysisId) ?? null
    : null;
  const recipients = state.recipients.filter((r) => r.changeId === changeId);
  const recipientIds = new Set(recipients.map((r) => r.id));

  const events = state.auditEvents
    .filter((e) => e.entityId === changeId || e.target === changeId || recipientIds.has(e.target) || recipientIds.has(e.entityId))
    .sort((a, b) => b.eventSeq - a.eventSeq)
    .map(toEventDTO);

  return {
    change: structuredClone(change),
    analysis: analysisRec ? toAnalysisDTO(analysisRec) : null,
    recipients: structuredClone(recipients),
    events,
  };
}

function assertBodyMatchesContractType(
  contractType: "API_CONTRACT" | "REQUIREMENT" | undefined,
  body: IntentBody,
): void {
  const expected = contractType ?? "API_CONTRACT";
  const actual = isRequirementDocument(body) ? "REQUIREMENT" : "API_CONTRACT";
  if (expected !== actual) {
    throw new DomainError(
      422,
      "UNSUPPORTED_CONTRACT",
      `Document type (${actual}) does not match target contract type (${expected}).`,
      false,
      { expected, actual },
    );
  }
}

// ---------------------------------------------------------------------------
// Activation Readiness & Atomic Activation Helper (Shared with auto-policy)
// ---------------------------------------------------------------------------

export function computeActivationReadinessFromState(
  state: ProjectState,
  change: ChangeDTO,
): ActivationReadiness {
  const blockers: string[] = [];

  // Gate 1: Change must be approved
  if (change.status !== "approved") {
    blockers.push(`변경 상태가 승인됨(approved)이 아닙니다 (현재: ${change.status}).`);
  }

  const contract = findContractById(state, change.contractId);
  if (!contract) {
    blockers.push("대상 규약을 찾을 수 없습니다.");
  } else {
    // Gate 2: baseVersionId must still match activeVersionId
    if (contract.activeVersionId !== change.baseVersionId) {
      blockers.push("기준 계약의 활성 버전이 이미 변경되었습니다. 최신 기준으로 다시 제안하세요.");
    }
    if (!change.approvedVersionId || !contract.versions.some((v) => v.id === change.approvedVersionId)) {
      blockers.push("승인된 후보 버전이 존재하지 않습니다.");
    }
  }

  // Gate 3: project.contextRevision must match approvedContextRevision
  if (
    change.approvedContextRevision !== undefined &&
    change.approvedContextRevision !== null &&
    change.approvedContextRevision !== state.project.contextRevision
  ) {
    blockers.push(
      `승인 이후 프로젝트 컨텍스트가 변경되었습니다 (승인 시 rev ${change.approvedContextRevision}, 현재 rev ${state.project.contextRevision}).`,
    );
  }

  const recipients = state.recipients.filter((r) => r.changeId === change.id);

  // Gate 4: No recipient may be blocked
  for (const r of recipients) {
    const agentName = findAgentById(state, r.agentId)?.displayName ?? r.agentId;
    if (r.status === "blocked") {
      blockers.push(`${agentName}: 차단됨 (${r.blockedReason ?? "사유 없음"})`);
    }
  }

  // Gate 5: All required recipients must be confirmed with matching report_hash
  for (const r of recipients.filter((x) => x.required)) {
    if (r.status === "blocked") continue; // already listed above
    const agentName = findAgentById(state, r.agentId)?.displayName ?? r.agentId;
    if (handshakeRequiresHuman(r.handshake)) {
      blockers.push(`${agentName}: 이해 내용(Handshake)에 대한 담당자 검토 답변이 필요합니다.`);
    } else if (!r.latestReport) {
      blockers.push(`${agentName}: 결과 보고가 아직 제출되지 않았습니다 (현재: ${r.status}).`);
    } else if (r.status !== "confirmed" || r.confirmedReportHash !== r.latestReport.reportHash) {
      blockers.push(`${agentName}: 최신 결과 보고에 대한 담당자 확인(confirmed)이 필요합니다.`);
    }
  }

  return { ready: blockers.length === 0, blockers };
}

/**
 * Executes atomic activation inside an already-locked `ProjectState` after all 5 gates pass.
 */
export function applyActivationInState(
  state: ProjectState,
  change: ChangeDTO,
  actorId: string,
  activatedBy: DecidedBy,
): void {
  const contract = findContractById(state, change.contractId);
  if (!contract || !change.approvedVersionId) {
    throw new DomainError(409, "INVALID_STATE", "Approved candidate version is missing.", false);
  }

  const now = new Date().toISOString();
  contract.activeVersionId = change.approvedVersionId;
  contract.revision = (contract.revision ?? 1) + 1;
  contract.lastActivatedAt = now;

  change.status = "activated";
  change.revision += 1;
  change.activatedAt = now;
  change.activatedBy = activatedBy;

  state.project.contextRevision += 1;

  appendAuditEvent(state, {
    actorId,
    entityType: "change",
    entityId: change.id,
    eventType: "change_activated",
    payload: {
      contractId: contract.id,
      activeVersionId: contract.activeVersionId,
      activatedBy,
      contextRevision: state.project.contextRevision,
    },
    target: change.id,
    result: `activeVersion -> ${contract.activeVersionId} (${activatedBy})`,
    simulated: false,
  });
}

// ---------------------------------------------------------------------------
// Propose & Update Proposal
// ---------------------------------------------------------------------------

export interface ProposeChangeInput {
  contractId: string;
  baseVersionId: string;
  proposedBody: IntentBody;
  reason: string;
  title?: string;
}

export async function proposeChange(
  ctx: AuthContext,
  input: ProposeChangeInput,
  idempotencyKey?: string | null,
): Promise<ChangeDTO> {
  const contractId = input.contractId.trim();
  const baseVersionId = input.baseVersionId.trim();
  const reason = input.reason.trim();
  if (!contractId || !baseVersionId || !reason) {
    throw new DomainError(
      400,
      "INVALID_INPUT",
      "contractId, baseVersionId, and reason are required.",
      false,
    );
  }

  const validBody = validateIntentDocument(input.proposedBody);
  const bodyHash = canonicalHash(validBody);
  const title = input.title?.trim() || `${validBody.contractKey} 변경 제안`;

  const requestHash = canonicalHash({
    op: "propose_change",
    contractId,
    baseVersionId,
    proposedBodyHash: bodyHash,
    reason,
    title,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: "propose_change",
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const contract = findContractById(state, contractId);
      if (!contract) {
        throw new DomainError(404, "NOT_FOUND", "Contract not found.", false);
      }
      assertBodyMatchesContractType(contract.type, validBody);

      const baseVersion = contract.versions.find((v) => v.id === baseVersionId);
      if (!baseVersion || contract.activeVersionId !== baseVersionId) {
        throw new DomainError(
          409,
          "ACTIVE_VERSION_CHANGED",
          "baseVersionId does not match the current active version of the contract.",
          false,
          { activeVersionId: contract.activeVersionId, baseVersionId },
        );
      }

      const now = new Date().toISOString();
      const change: ChangeDTO = {
        id: newId("chg"),
        projectId: state.project.id,
        title,
        contractId: contract.id,
        baseVersionId: baseVersion.id,
        proposedBody: validBody,
        proposedBodyHash: bodyHash,
        reason,
        proposedBy: ctx.actorId,
        status: "draft",
        revision: 1,
        proposalRevision: 1,
        latestAnalysisId: null,
        approvedVersionId: null,
        approvedAnalysisId: null,
        approvedContextRevision: null,
        createdAt: now,
        approvedAt: null,
        activatedAt: null,
        decisionReason: null,
      };

      state.changes.unshift(change);

      if (ctx.role === "agent" && ctx.agentId) {
        const agent = findAgentById(state, ctx.agentId);
        if (agent) agent.lastExplicitActivityAt = now;
      }

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "change",
        entityId: change.id,
        eventType: "change_proposed",
        payload: {
          contractId: change.contractId,
          baseVersionId: change.baseVersionId,
          proposedBodyHash: bodyHash,
        },
        target: change.id,
        result: "draft (rev 1)",
        simulated: false,
      });

      return { resultRef: change.id, data: structuredClone(change) };
    },
  });

  return data;
}

export interface UpdateProposalInput {
  expectedRevision: number;
  proposedBody: IntentBody;
  reason: string;
  title?: string;
}

export async function updateProposal(
  ctx: AuthContext,
  changeId: string,
  input: UpdateProposalInput,
  idempotencyKey?: string | null,
): Promise<ChangeDTO> {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainError(400, "INVALID_INPUT", "reason is required.", false, { field: "reason" });
  }

  const validBody = validateIntentDocument(input.proposedBody);
  const bodyHash = canonicalHash(validBody);

  const requestHash = canonicalHash({
    op: "update_proposal",
    changeId,
    expectedRevision: input.expectedRevision,
    proposedBodyHash: bodyHash,
    reason,
    title: input.title,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `update_proposal:${changeId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (ctx.role !== "owner" && change.proposedBy !== ctx.actorId) {
        throw new DomainError(
          403,
          "FORBIDDEN",
          "Only the proposer or project owner can update this change proposal.",
          false,
        );
      }
      if (change.status !== "draft" && change.status !== "analyzed") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Cannot modify proposal when change status is "${change.status}".`,
          false,
          { status: change.status },
        );
      }
      if (change.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Change revision mismatch (expected ${input.expectedRevision}, actual ${change.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      const contract = findContractById(state, change.contractId);
      if (contract) {
        assertBodyMatchesContractType(contract.type, validBody);
      }

      change.proposedBody = validBody;
      change.proposedBodyHash = bodyHash;
      change.reason = reason;
      if (input.title?.trim()) {
        change.title = input.title.trim();
      }
      change.status = "draft";
      change.revision += 1;
      change.proposalRevision += 1;

      // Mark all prior succeeded analyses for this change as stale
      for (const a of state.analyses) {
        if (a.changeId === change.id && a.state === "succeeded") {
          a.state = "stale";
        }
      }

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "change",
        entityId: change.id,
        eventType: "change_updated",
        payload: {
          revision: change.revision,
          proposalRevision: change.proposalRevision,
          proposedBodyHash: bodyHash,
        },
        target: change.id,
        result: `draft (proposalRev ${change.proposalRevision})`,
        simulated: false,
      });

      return { resultRef: change.id, data: structuredClone(change) };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Read Change Detail & Activation Readiness
// ---------------------------------------------------------------------------

/** Pure read: returns ChangeDetail without mutating state or emitting events. */
export async function getChangeDetail(
  ctx: AuthContext,
  changeId: string,
): Promise<ChangeDetail> {
  const state = await getProjectStateForAuth(ctx);
  return buildChangeDetailFromState(state, changeId);
}

/** Pure read: computes all 5 activation readiness gates. */
export async function getActivationReadiness(
  ctx: AuthContext,
  changeId: string,
): Promise<ActivationReadiness> {
  const state = await getProjectStateForAuth(ctx);
  const change = findChangeById(state, changeId);
  if (!change) {
    throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
  }
  return computeActivationReadinessFromState(state, change);
}

// ---------------------------------------------------------------------------
// Hybrid Impact Analysis (AI OUTSIDE Lock — INV-06 / INV-08 / INV-10)
// ---------------------------------------------------------------------------

function buildAutoRecipientPlan(
  state: ProjectState,
  findings: ImpactFinding[],
): RecipientPlanItem[] {
  const byAgent = new Map<string, string[]>();
  for (const f of findings) {
    if (f.verdict === "no_evidence") continue;
    const task = findTaskById(state, f.taskId);
    if (!task) continue;
    if (!findAgentById(state, task.ownerAgentId)) continue;
    const list = byAgent.get(task.ownerAgentId) ?? [];
    if (!list.includes(task.id)) list.push(task.id);
    byAgent.set(task.ownerAgentId, list);
  }

  return Array.from(byAgent.entries()).map(([agentId, taskIds]) => ({
    agentId,
    taskIds,
    required: true,
    request: `${taskIds.map((id) => findTaskById(state, id)?.title ?? id).join(", ")}: 변경된 의도를 확인하고 이해 내용·적용 계획을 제출한 뒤 결과를 보고해 주세요.`,
  }));
}

/**
 * Helper used both by explicit `approveChange` and `auto_policy` inside `analyzeChange`.
 * Always keeps `contract.activeVersionId` UNCHANGED (INV-03).
 */
function applyApprovalInState(
  state: ProjectState,
  change: ChangeDTO,
  analysis: AnalysisRecord,
  recipientPlan: RecipientPlanItem[],
  excludedFindings: ExcludedFinding[],
  actorId: string,
  decidedBy: DecidedBy,
): void {
  const contract = findContractById(state, change.contractId);
  if (!contract) {
    throw new DomainError(404, "NOT_FOUND", "Contract not found.", false);
  }
  if (contract.activeVersionId !== change.baseVersionId) {
    throw new DomainError(
      409,
      "ACTIVE_VERSION_CHANGED",
      "The contract active version changed after this proposal was created.",
      false,
    );
  }
  if (getApprovedChangeForContract(state, contract.id)) {
    throw new DomainError(
      409,
      "APPROVED_CHANGE_EXISTS",
      "Another approved change is already active for this contract. Activate or cancel it first.",
      false,
    );
  }

  const nextVersionNumber =
    contract.versions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
  const candidateVersionId = `${contract.id}-v${nextVersionNumber}`;
  const now = new Date().toISOString();

  // INV-03: Create immutable candidate version WITHOUT changing activeVersionId!
  const candidateVersion: ContractVersion = {
    id: candidateVersionId,
    contractId: contract.id,
    version: nextVersionNumber,
    body: structuredClone(change.proposedBody),
    bodyHash: canonicalHash(change.proposedBody),
    parentVersionId: change.baseVersionId,
    authorId: change.proposedBy ?? actorId,
    createdAt: now,
    createdByChangeId: change.id,
  };
  contract.versions.push(candidateVersion);

  const createdRecipients: RecipientDTO[] = recipientPlan.map((item) => ({
    id: newId("rcpt"),
    changeId: change.id,
    agentId: item.agentId,
    taskIds: [...item.taskIds],
    required: Boolean(item.required),
    request: item.request.trim(),
    status: "pending",
    revision: 1,
    acknowledgedAt: null,
    latestReport: null,
    confirmedReportHash: null,
    confirmedAt: null,
    reviewNote: null,
    blockedReason: null,
    acknowledgedVersion: null,
    handshake: null,
    createdAt: now,
  }));
  state.recipients.push(...createdRecipients);

  change.status = "approved";
  change.revision += 1;
  change.approvedVersionId = candidateVersionId;
  change.approvedAnalysisId = analysis.id;
  change.approvedContextRevision = state.project.contextRevision;
  change.approvedAt = now;
  change.decidedBy = decidedBy;

  appendAuditEvent(state, {
    actorId,
    entityType: "change",
    entityId: change.id,
    eventType: "change_approved",
    payload: {
      analysisId: analysis.id,
      approvedVersionId: candidateVersionId,
      recipientCount: createdRecipients.length,
      excludedCount: excludedFindings.length,
      decidedBy,
      activeVersionUnchanged: contract.activeVersionId,
    },
    target: change.id,
    result: `approved (${createdRecipients.length} recipients, candidate v${nextVersionNumber}, active unchanged)`,
    simulated: false,
  });
}

export async function analyzeChange(
  ctx: AuthContext,
  changeId: string,
  input: { expectedRevision: number },
  idempotencyKey?: string | null,
): Promise<ChangeDetail> {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }

  // Phase 1: Freeze input snapshot & validate limits WITHOUT holding lock across AI call (INV-10)
  const initialState = await getProjectStateForAuth(ctx);
  const initialChange = findChangeById(initialState, changeId);
  if (!initialChange) {
    throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
  }
  if (ctx.role !== "owner" && initialChange.proposedBy !== ctx.actorId) {
    throw new DomainError(
      403,
      "FORBIDDEN",
      "Only the proposer or project owner can run analysis on this change.",
      false,
    );
  }
  if (initialChange.status !== "draft" && initialChange.status !== "analyzed") {
    throw new DomainError(
      409,
      "INVALID_STATE",
      `Cannot analyze a change in "${initialChange.status}" state.`,
      false,
      { status: initialChange.status },
    );
  }
  if (initialChange.revision !== input.expectedRevision) {
    throw new DomainError(
      409,
      "REVISION_CONFLICT",
      `Change revision mismatch (expected ${input.expectedRevision}, actual ${initialChange.revision}).`,
      true,
      { expectedRevision: input.expectedRevision, actualRevision: initialChange.revision },
    );
  }

  const initialContract = findContractById(initialState, initialChange.contractId);
  if (!initialContract) {
    throw new DomainError(404, "NOT_FOUND", "Target contract not found.", false);
  }
  const baseVersion = initialContract.versions.find((v) => v.id === initialChange.baseVersionId);
  if (!baseVersion) {
    throw new DomainError(404, "NOT_FOUND", "Base contract version not found.", false);
  }

  const tasksClone = structuredClone(initialState.tasks);
  const baseBodyClone = structuredClone(baseVersion.body);
  const proposedBodyClone = structuredClone(initialChange.proposedBody);

  // Pre-validate contract format (422) and input limits (413) before calling AI
  validateIntentDocument(baseBodyClone);
  validateIntentDocument(proposedBodyClone);
  enforceAnalysisInputLimits(baseBodyClone, proposedBodyClone, tasksClone);

  const snapshot: AnalysisSnapshot = {
    proposalRevision: initialChange.proposalRevision,
    projectContextRevision: initialState.project.contextRevision,
    baseVersionId: initialChange.baseVersionId,
    proposedBodyHash: initialChange.proposedBodyHash ?? canonicalHash(proposedBodyClone),
    taskRevisions: Object.fromEntries(tasksClone.map((t) => [t.id, t.revision])),
    analyzedTaskIds: tasksClone.map((t) => t.id),
    repositoryScanned: false,
  };
  const inputHash = canonicalHash({
    snapshot,
    baseBody: baseBodyClone,
    proposedBody: proposedBodyClone,
    tasks: tasksClone.map((t) => ({
      id: t.id,
      revision: t.revision,
      contractRefs: t.contractRefs,
      snippetHashes: t.snippets.map((s) => s.sha256),
    })),
  });

  // Phase 2: Execute Hybrid Impact Analysis OUTSIDE project lock (INV-10)
  const startedAt = new Date().toISOString();
  const pipelineResult = await executeHybridAnalysisPipeline({
    contractId: initialChange.contractId,
    reason: initialChange.reason,
    baseBody: baseBodyClone,
    proposedBody: proposedBodyClone,
    tasks: tasksClone,
  });
  const finishedAt = new Date().toISOString();

  // Phase 3: Re-acquire project lock, verify revision has not drifted, persist result atomically
  const requestHash = canonicalHash({
    op: "analyze_change",
    changeId,
    expectedRevision: input.expectedRevision,
    proposalRevision: snapshot.proposalRevision,
  });

  if (!pipelineResult.ok) {
    // INV-06: Record failed analysis honestly on disk and throw structured AI error
    const failedAnalysisId = newId("anl");
    await mutateProject(ctx.projectId, (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (change.revision !== input.expectedRevision || change.proposalRevision !== snapshot.proposalRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          "Change was modified while analysis was running. Re-fetch and retry.",
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      const failedRecord: AnalysisRecord = {
        id: failedAnalysisId,
        projectId: state.project.id,
        changeId: change.id,
        state: "failed",
        proposalRevision: snapshot.proposalRevision,
        summary: `AI 분석 실패 (${pipelineResult.error.code}): ${pipelineResult.error.message}`,
        diff: pipelineResult.diff,
        findings: [],
        coverage: pipelineResult.coverage,
        engine: pipelineResult.engine,
        error: {
          code: pipelineResult.error.code,
          message: pipelineResult.error.message,
        },
        startedAt,
        finishedAt,
        snapshot,
        inputHash,
        model: pipelineResult.model,
        errorCode: pipelineResult.error.code,
      };
      state.analyses.push(failedRecord);
      change.latestAnalysisId = failedAnalysisId;
      change.revision += 1;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "analysis",
        entityId: failedAnalysisId,
        eventType: "analysis_failed",
        payload: {
          changeId: change.id,
          code: pipelineResult.error.code,
          engine: pipelineResult.engine,
        },
        target: change.id,
        result: `${pipelineResult.error.code}: ${pipelineResult.error.message}`,
        simulated: false,
      });
    });

    throw new DomainError(
      pipelineResult.error.httpStatus,
      pipelineResult.error.code,
      pipelineResult.error.message,
      true,
      { analysisId: failedAnalysisId, changeId },
    );
  }

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `analyze_change:${changeId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (change.status !== "draft" && change.status !== "analyzed") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Cannot save analysis for change in "${change.status}" state.`,
          false,
        );
      }
      if (change.revision !== input.expectedRevision || change.proposalRevision !== snapshot.proposalRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          "Change was modified while analysis was running. Re-fetch and retry.",
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      const analysisId = newId("anl");
      const record: AnalysisRecord = {
        id: analysisId,
        projectId: state.project.id,
        changeId: change.id,
        state: "succeeded",
        proposalRevision: snapshot.proposalRevision,
        summary: pipelineResult.summary,
        diff: pipelineResult.diff,
        findings: pipelineResult.findings,
        coverage: pipelineResult.coverage,
        engine: pipelineResult.engine,
        error: null,
        startedAt,
        finishedAt,
        snapshot,
        inputHash,
        model: pipelineResult.model,
        errorCode: null,
      };
      state.analyses.push(record);

      change.status = "analyzed";
      change.latestAnalysisId = analysisId;
      change.revision += 1;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "analysis",
        entityId: analysisId,
        eventType: "analysis_succeeded",
        payload: {
          changeId: change.id,
          engine: record.engine,
          findingCount: record.findings.length,
          affectedCount: record.findings.filter((f) => f.verdict === "affected").length,
        },
        target: change.id,
        result: record.summary,
        simulated: false,
      });

      // If project approvalPolicy === "auto" and owner initiated analysis, auto-approve
      // non-empty recipient plan while still keeping activeVersionId unchanged (INV-03).
      if (
        state.project.approvalPolicy === "auto" &&
        ctx.role === "owner" &&
        !getApprovedChangeForContract(state, change.contractId) &&
        snapshot.projectContextRevision === state.project.contextRevision
      ) {
        const autoPlan = buildAutoRecipientPlan(state, record.findings);
        if (autoPlan.length > 0) {
          applyApprovalInState(
            state,
            change,
            record,
            autoPlan,
            [],
            "auto_policy",
            "auto_policy",
          );
        }
      }

      return {
        resultRef: analysisId,
        data: buildChangeDetailFromState(state, change.id),
      };
    },
  });

  return data;
}

// ---------------------------------------------------------------------------
// Approve, Reject, Cancel & Activate
// ---------------------------------------------------------------------------

export interface ApproveChangeInput {
  expectedRevision: number;
  analysisId: string;
  recipientPlan: RecipientPlanItem[];
  excludedFindings: ExcludedFinding[];
  decidedBy?: DecidedBy;
}

export async function approveChange(
  ctx: AuthContext,
  changeId: string,
  input: ApproveChangeInput,
  idempotencyKey?: string | null,
): Promise<ChangeDetail> {
  requireOwner(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const analysisId = input.analysisId.trim();
  if (!analysisId) {
    throw new DomainError(400, "INVALID_INPUT", "analysisId is required.", false, {
      field: "analysisId",
    });
  }

  const recipientPlan = input.recipientPlan ?? [];
  const excludedFindings = input.excludedFindings ?? [];

  const requestHash = canonicalHash({
    op: "approve_change",
    changeId,
    expectedRevision: input.expectedRevision,
    analysisId,
    recipientPlan,
    excludedFindings,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `approve_change:${changeId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (change.status !== "analyzed") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Only analyzed changes can be approved (current status: ${change.status}).`,
          false,
          { status: change.status },
        );
      }
      if (change.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Change revision mismatch (expected ${input.expectedRevision}, actual ${change.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      const analysis = findAnalysisById(state, analysisId);
      if (
        !analysis ||
        analysis.changeId !== change.id ||
        analysis.id !== change.latestAnalysisId ||
        analysis.state !== "succeeded" ||
        analysis.proposalRevision !== change.proposalRevision ||
        analysis.snapshot.projectContextRevision !== state.project.contextRevision
      ) {
        throw new DomainError(
          409,
          "STALE_ANALYSIS",
          "The referenced analysis is missing, failed, or stale relative to current proposal/context. Please re-analyze.",
          true,
          { analysisId, latestAnalysisId: change.latestAnalysisId },
        );
      }

      // Validate recipientPlan & excludedFindings thoroughly
      const seenAgents = new Set<string>();
      const coveredTasks = new Set<string>();

      for (let i = 0; i < recipientPlan.length; i += 1) {
        const item = recipientPlan[i];
        if (!item.agentId?.trim() || !findAgentById(state, item.agentId)) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `recipientPlan[${i}].agentId "${item.agentId}" does not exist in this project.`,
            false,
            { index: i, agentId: item.agentId },
          );
        }
        if (seenAgents.has(item.agentId)) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `Duplicate agentId "${item.agentId}" in recipientPlan.`,
            false,
            { index: i, agentId: item.agentId },
          );
        }
        seenAgents.add(item.agentId);

        if (!item.request?.trim()) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `recipientPlan[${i}].request must be a non-empty instruction.`,
            false,
            { index: i, agentId: item.agentId },
          );
        }
        if (!Array.isArray(item.taskIds) || item.taskIds.length === 0) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `recipientPlan[${i}].taskIds must contain at least one task.`,
            false,
            { index: i, agentId: item.agentId },
          );
        }
        for (const taskId of item.taskIds) {
          const task = findTaskById(state, taskId);
          if (!task) {
            throw new DomainError(
              400,
              "INVALID_INPUT",
              `recipientPlan[${i}] references unknown taskId "${taskId}".`,
              false,
              { index: i, taskId },
            );
          }
          if (task.ownerAgentId !== item.agentId) {
            throw new DomainError(
              400,
              "INVALID_INPUT",
              `Task "${taskId}" belongs to "${task.ownerAgentId}", not "${item.agentId}".`,
              false,
              { index: i, taskId, agentId: item.agentId, ownerAgentId: task.ownerAgentId },
            );
          }
          coveredTasks.add(taskId);
        }
      }

      for (let i = 0; i < excludedFindings.length; i += 1) {
        const ex = excludedFindings[i];
        if (!ex.taskId?.trim() || !findTaskById(state, ex.taskId)) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `excludedFindings[${i}].taskId "${ex.taskId}" does not exist in this project.`,
            false,
            { index: i, taskId: ex.taskId },
          );
        }
        if (!ex.reason?.trim()) {
          throw new DomainError(
            400,
            "INVALID_INPUT",
            `excludedFindings[${i}].reason is required when excluding task "${ex.taskId}".`,
            false,
            { index: i, taskId: ex.taskId },
          );
        }
        coveredTasks.add(ex.taskId);
      }

      const requiredFindings = analysis.findings
        .filter((f) => f.verdict !== "no_evidence")
        .map((f) => f.taskId);
      const missingCoverage = requiredFindings.filter((taskId) => !coveredTasks.has(taskId));
      if (missingCoverage.length > 0) {
        throw new DomainError(
          400,
          "INVALID_INPUT",
          `Every affected, possible, or unknown finding must be included in recipientPlan or excludedFindings with a reason. Missing: ${missingCoverage.join(", ")}`,
          false,
          { missingTaskIds: missingCoverage },
        );
      }

      const decidedBy: DecidedBy =
        state.project.approvalPolicy === "auto"
          ? "auto_policy"
          : input.decidedBy === "auto_policy"
            ? "human"
            : "human";

      applyApprovalInState(
        state,
        change,
        analysis,
        recipientPlan,
        excludedFindings,
        ctx.actorId,
        decidedBy,
      );

      return {
        resultRef: change.approvedVersionId,
        data: buildChangeDetailFromState(state, change.id),
      };
    },
  });

  return data;
}

export async function rejectChange(
  ctx: AuthContext,
  changeId: string,
  input: { expectedRevision: number; reason: string },
  idempotencyKey?: string | null,
): Promise<ChangeDetail> {
  requireOwner(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainError(400, "INVALID_INPUT", "Rejection reason is required.", false, {
      field: "reason",
    });
  }

  const requestHash = canonicalHash({
    op: "reject_change",
    changeId,
    expectedRevision: input.expectedRevision,
    reason,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `reject_change:${changeId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (change.status !== "draft" && change.status !== "analyzed") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Cannot reject a change in "${change.status}" state.`,
          false,
          { status: change.status },
        );
      }
      if (change.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Change revision mismatch (expected ${input.expectedRevision}, actual ${change.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      change.status = "rejected";
      change.revision += 1;
      change.decisionReason = reason;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "change",
        entityId: change.id,
        eventType: "change_rejected",
        payload: { reason },
        target: change.id,
        result: reason,
        simulated: false,
      });

      return { resultRef: change.id, data: buildChangeDetailFromState(state, change.id) };
    },
  });

  return data;
}

export async function cancelChange(
  ctx: AuthContext,
  changeId: string,
  input: { expectedRevision: number; reason?: string },
  idempotencyKey?: string | null,
): Promise<ChangeDetail> {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }
  const reason = input.reason?.trim() || "Cancelled by requester";

  const requestHash = canonicalHash({
    op: "cancel_change",
    changeId,
    expectedRevision: input.expectedRevision,
    reason,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `cancel_change:${changeId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (ctx.role !== "owner" && change.proposedBy !== ctx.actorId) {
        throw new DomainError(
          403,
          "FORBIDDEN",
          "Only the proposer or project owner can cancel this change.",
          false,
        );
      }
      if (change.status !== "draft" && change.status !== "analyzed" && change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Cannot cancel a change in "${change.status}" state.`,
          false,
          { status: change.status },
        );
      }
      if (change.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Change revision mismatch (expected ${input.expectedRevision}, actual ${change.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      change.status = "cancelled";
      change.revision += 1;
      change.decisionReason = reason;

      appendAuditEvent(state, {
        actorId: ctx.actorId,
        entityType: "change",
        entityId: change.id,
        eventType: "change_cancelled",
        payload: { reason },
        target: change.id,
        result: reason,
        simulated: false,
      });

      return { resultRef: change.id, data: buildChangeDetailFromState(state, change.id) };
    },
  });

  return data;
}

export async function activateChange(
  ctx: AuthContext,
  changeId: string,
  input: { expectedRevision: number; decidedBy?: DecidedBy },
  idempotencyKey?: string | null,
): Promise<ChangeDetail> {
  requireOwner(ctx);

  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new DomainError(400, "INVALID_INPUT", "expectedRevision must be a positive integer.", false, {
      field: "expectedRevision",
    });
  }

  const requestHash = canonicalHash({
    op: "activate_change",
    changeId,
    expectedRevision: input.expectedRevision,
  });

  const { data } = await withIdempotentProjectMutation({
    projectId: ctx.projectId,
    actorId: ctx.actorId,
    operation: `activate_change:${changeId}`,
    idempotencyKey,
    requestHash,
    execute: (state) => {
      const change = findChangeById(state, changeId);
      if (!change) {
        throw new DomainError(404, "NOT_FOUND", "Change not found.", false);
      }
      if (change.revision !== input.expectedRevision) {
        throw new DomainError(
          409,
          "REVISION_CONFLICT",
          `Change revision mismatch (expected ${input.expectedRevision}, actual ${change.revision}).`,
          true,
          { expectedRevision: input.expectedRevision, actualRevision: change.revision },
        );
      }

      // Check all 5 activation gates with specific SDD error codes
      if (change.status !== "approved") {
        throw new DomainError(
          409,
          "INVALID_STATE",
          `Only approved changes can be activated (current status: ${change.status}).`,
          false,
          { status: change.status },
        );
      }
      const contract = findContractById(state, change.contractId);
      if (!contract || contract.activeVersionId !== change.baseVersionId) {
        throw new DomainError(
          409,
          "ACTIVE_VERSION_CHANGED",
          "The contract active version changed after approval.",
          false,
          {
            activeVersionId: contract?.activeVersionId ?? null,
            baseVersionId: change.baseVersionId,
          },
        );
      }
      if (
        change.approvedContextRevision !== undefined &&
        change.approvedContextRevision !== null &&
        change.approvedContextRevision !== state.project.contextRevision
      ) {
        throw new DomainError(
          409,
          "CONTEXT_CHANGED",
          "Project context changed after approval; re-verify before activating.",
          false,
          {
            approvedContextRevision: change.approvedContextRevision,
            currentContextRevision: state.project.contextRevision,
          },
        );
      }

      const readiness = computeActivationReadinessFromState(state, change);
      if (!readiness.ready) {
        throw new DomainError(
          409,
          "RECIPIENTS_NOT_CONFIRMED",
          readiness.blockers.join(" / "),
          false,
          { blockers: readiness.blockers },
        );
      }

      const activatedBy: DecidedBy =
        input.decidedBy ?? (state.project.approvalPolicy === "auto" ? "auto_policy" : "human");
      applyActivationInState(state, change, ctx.actorId, activatedBy);

      return {
        resultRef: change.approvedVersionId,
        data: buildChangeDetailFromState(state, change.id),
      };
    },
  });

  return data;
}

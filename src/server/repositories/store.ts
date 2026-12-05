/**
 * Project-Scoped Atomic File Persistence Store (CG-02 / INV-02 / INV-09 / TX-01).
 *
 * - Each project lives in its own isolated JSON file under
 *   `${CG_DATA_DIR || "/tmp/commonground-v1-store"}/projects/<projectId>.json`.
 * - Token hash lookup uses `${DATA_DIR}/tokens/<tokenHash>.json` for O(1) auth resolution
 *   without scanning other projects or storing raw tokens.
 * - Per-project async mutex (`withProjectLock`) guarantees atomic read-modify-write
 *   for approvals, activations, monotonic `event_seq`, and `mutation_keys` idempotency.
 * - Zero shared mutable domain state in module globals (only lock promises are queued).
 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DomainError,
  type AgentView,
  type AnalysisRecord,
  type AuditEventRecord,
  type AuthContext,
  type ChangeDTO,
  type ContractView,
  type CredentialRecord,
  type EventDTO,
  type MutationKeyRecord,
  type ProjectRecord,
  type ProjectSnapshot,
  type ProjectState,
  type RecipientDTO,
  type TaskSnapshot,
} from "@/domain";

const DEFAULT_DATA_DIR = "/tmp/commonground-v1-store";
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_HASH_RE = /^[a-f0-9]{64}$/;

// Process-wide lock queue only (holds NO project data — respects INV-02).
const GLOBAL_LOCK_KEY = "__commonground_project_locks_v1__";
type LockMap = Map<string, Promise<void>>;

function getLockMap(): LockMap {
  const g = globalThis as Record<string, unknown>;
  if (!(g[GLOBAL_LOCK_KEY] instanceof Map)) {
    g[GLOBAL_LOCK_KEY] = new Map<string, Promise<void>>();
  }
  return g[GLOBAL_LOCK_KEY] as LockMap;
}

export function getDataDir(): string {
  return process.env.CG_DATA_DIR?.trim() || DEFAULT_DATA_DIR;
}

function assertSafeProjectId(projectId: string): string {
  if (!SAFE_ID_RE.test(projectId)) {
    throw new DomainError(400, "VALIDATION_ERROR", "Invalid project identifier format.", false);
  }
  return projectId;
}

function projectFilePath(projectId: string): string {
  const safeId = assertSafeProjectId(projectId);
  return path.join(getDataDir(), "projects", `${safeId}.json`);
}

function tokenIndexFilePath(tokenHash: string): string {
  if (!SAFE_HASH_RE.test(tokenHash)) {
    throw new DomainError(401, "UNAUTHORIZED", "Invalid authentication token.", false);
  }
  return path.join(getDataDir(), "tokens", `${tokenHash}.json`);
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  await writeFile(tmpPath, payload, { encoding: "utf8", mode: 0o600 });
  await rename(tmpPath, filePath);
}

async function readJsonOrNull<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT") return null;
    throw err;
  }
}

interface TokenIndexEntry {
  projectId: string;
  credentialId: string;
}

async function writeTokenIndex(credential: CredentialRecord): Promise<void> {
  const entry: TokenIndexEntry = {
    projectId: credential.projectId,
    credentialId: credential.id,
  };
  await writeJsonAtomic(tokenIndexFilePath(credential.tokenHash), entry);
}

// ---------------------------------------------------------------------------
// Per-Project Async Mutex (TX-01)
// ---------------------------------------------------------------------------

/**
 * Serializes all read-modify-write operations for the same `projectId`.
 * NEVER hold this lock across external AI / network calls.
 */
export async function withProjectLock<T>(
  projectId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const safeId = assertSafeProjectId(projectId);
  const locks = getLockMap();
  const prev = locks.get(safeId) ?? Promise.resolve();

  let releaseCurrent!: () => void;
  const currentDone = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = prev.then(() => currentDone);
  locks.set(safeId, chained);

  await prev;
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (locks.get(safeId) === chained) {
      locks.delete(safeId);
    }
  }
}

// ---------------------------------------------------------------------------
// Core Project Persistence
// ---------------------------------------------------------------------------

export async function createProjectState(state: ProjectState): Promise<void> {
  const projectId = assertSafeProjectId(state.project.id);
  await withProjectLock(projectId, async () => {
    const file = projectFilePath(projectId);
    const existing = await readJsonOrNull<ProjectState>(file);
    if (existing) {
      throw new DomainError(409, "PROJECT_EXISTS", "Project already exists.", false);
    }
    await writeJsonAtomic(file, state);
    for (const cred of state.credentials) {
      await writeTokenIndex(cred);
    }
  });
}

export async function loadProjectState(projectId: string): Promise<ProjectState | null> {
  if (!SAFE_ID_RE.test(projectId)) return null;
  return readJsonOrNull<ProjectState>(projectFilePath(projectId));
}

export async function getProjectStateForAuth(ctx: AuthContext): Promise<ProjectState> {
  const state = await loadProjectState(ctx.projectId);
  if (!state) {
    throw new DomainError(404, "NOT_FOUND", "Project not found.", false);
  }
  if (state.project.expiresAt && Date.parse(state.project.expiresAt) <= Date.now()) {
    throw new DomainError(401, "UNAUTHORIZED", "Project session has expired.", false);
  }
  return state;
}

export async function deleteProjectState(projectId: string): Promise<void> {
  const safeId = assertSafeProjectId(projectId);
  await withProjectLock(safeId, async () => {
    const state = await loadProjectState(safeId);
    if (state) {
      for (const cred of state.credentials) {
        await unlink(tokenIndexFilePath(cred.tokenHash)).catch(() => undefined);
      }
    }
    await unlink(projectFilePath(safeId)).catch(() => undefined);
  });
}

/**
 * Atomically loads, clones, mutates, and persists a project under `withProjectLock`.
 * If `mutator` throws, no partial state is written to disk.
 */
export async function mutateProject<T>(
  projectId: string,
  mutator: (state: ProjectState) => Promise<T> | T,
): Promise<T> {
  const safeId = assertSafeProjectId(projectId);
  return withProjectLock(safeId, async () => {
    const current = await loadProjectState(safeId);
    if (!current) {
      throw new DomainError(404, "NOT_FOUND", "Project not found.", false);
    }
    if (current.project.expiresAt && Date.parse(current.project.expiresAt) <= Date.now()) {
      throw new DomainError(401, "UNAUTHORIZED", "Project session has expired.", false);
    }

    const prevTokenHashes = new Set(current.credentials.map((c) => c.tokenHash));
    const draft = structuredClone(current);
    const result = await mutator(draft);
    draft.project.updatedAt = new Date().toISOString();

    await writeJsonAtomic(projectFilePath(safeId), draft);

    for (const cred of draft.credentials) {
      if (!prevTokenHashes.has(cred.tokenHash)) {
        await writeTokenIndex(cred);
      }
    }

    return result;
  });
}

// ---------------------------------------------------------------------------
// Credentials Lookup & Management (INV-09)
// ---------------------------------------------------------------------------

export async function findCredentialByTokenHash(
  tokenHash: string,
): Promise<{ credential: CredentialRecord; project: ProjectRecord } | null> {
  if (!SAFE_HASH_RE.test(tokenHash)) return null;
  const idx = await readJsonOrNull<TokenIndexEntry>(tokenIndexFilePath(tokenHash));
  if (!idx) return null;

  const state = await loadProjectState(idx.projectId);
  if (!state) return null;

  const credential = state.credentials.find(
    (c) => c.id === idx.credentialId && c.tokenHash === tokenHash,
  );
  if (!credential) return null;

  return { credential, project: state.project };
}

export async function registerCredential(
  projectId: string,
  credential: CredentialRecord,
): Promise<void> {
  if (credential.projectId !== projectId) {
    throw new DomainError(404, "NOT_FOUND", "Project not found.", false);
  }
  await mutateProject(projectId, (state) => {
    state.credentials.push(credential);
  });
}

export async function revokeCredential(
  ctx: AuthContext,
  credentialId: string,
): Promise<void> {
  await mutateProject(ctx.projectId, (state) => {
    const target = state.credentials.find((c) => c.id === credentialId);
    if (!target) {
      throw new DomainError(404, "NOT_FOUND", "Credential not found.", false);
    }
    target.revokedAt = new Date().toISOString();
  });
}

// ---------------------------------------------------------------------------
// Idempotency (`mutation_keys`: projectId + actorId + operation + key)
// ---------------------------------------------------------------------------

export interface IdempotencyCheckInput {
  actorId: string;
  operation: string;
  key: string;
  requestHash: string;
}

export type IdempotencyCheckResult =
  | { status: "proceed"; record: MutationKeyRecord }
  | { status: "replay"; resultRef: string | null; responsePayload: unknown };

function findMutationKey(
  state: ProjectState,
  actorId: string,
  operation: string,
  key: string,
): MutationKeyRecord | undefined {
  return state.mutationKeys.find(
    (m) =>
      m.projectId === state.project.id &&
      m.actorId === actorId &&
      m.operation === operation &&
      m.key === key,
  );
}

/**
 * Evaluates idempotency scope `(projectId, actorId, operation, key)` with `requestHash`.
 * - Completed with same `requestHash`: returns `{ status: "replay", ... }` (no new event).
 * - Different `requestHash`: throws `409 IDEMPOTENCY_MISMATCH`.
 * - Currently `in_progress`: throws `409 REQUEST_IN_PROGRESS`.
 */
export function checkOrBeginIdempotency(
  state: ProjectState,
  input: IdempotencyCheckInput,
): IdempotencyCheckResult {
  const existing = findMutationKey(state, input.actorId, input.operation, input.key);
  if (existing) {
    if (existing.requestHash !== input.requestHash) {
      throw new DomainError(
        409,
        "IDEMPOTENCY_MISMATCH",
        "Idempotency-Key was reused with a different request payload.",
        false,
        { operation: input.operation },
      );
    }
    if (existing.state === "in_progress") {
      throw new DomainError(
        409,
        "REQUEST_IN_PROGRESS",
        "A request with this Idempotency-Key is already in progress.",
        true,
        { operation: input.operation },
      );
    }
    if (existing.state === "completed") {
      return {
        status: "replay",
        resultRef: existing.resultRef,
        responsePayload: existing.responsePayload,
      };
    }
    // Previously failed key: allow retry cleanly
    existing.state = "in_progress";
    existing.updatedAt = new Date().toISOString();
    return { status: "proceed", record: existing };
  }

  const now = new Date().toISOString();
  const record: MutationKeyRecord = {
    projectId: state.project.id,
    actorId: input.actorId,
    operation: input.operation,
    key: input.key,
    requestHash: input.requestHash,
    resultRef: null,
    state: "in_progress",
    createdAt: now,
    updatedAt: now,
  };
  state.mutationKeys.push(record);
  return { status: "proceed", record };
}

export function completeIdempotency(
  state: ProjectState,
  input: {
    actorId: string;
    operation: string;
    key: string;
    resultRef: string | null;
    responsePayload: unknown;
  },
): void {
  const rec = findMutationKey(state, input.actorId, input.operation, input.key);
  if (!rec) return;
  rec.state = "completed";
  rec.resultRef = input.resultRef;
  rec.responsePayload = input.responsePayload;
  rec.updatedAt = new Date().toISOString();
}

export function failIdempotency(
  state: ProjectState,
  input: { actorId: string; operation: string; key: string },
): void {
  const rec = findMutationKey(state, input.actorId, input.operation, input.key);
  if (!rec) return;
  rec.state = "failed";
  rec.updatedAt = new Date().toISOString();
}

export interface IdempotentMutationOptions<T> {
  projectId: string;
  actorId: string;
  operation: string;
  idempotencyKey?: string | null;
  requestHash: string;
  execute: (state: ProjectState) => Promise<{ resultRef: string | null; data: T }> | { resultRef: string | null; data: T };
}

/**
 * Executes an atomic, optionally idempotent mutation under `withProjectLock`.
 * When `idempotencyKey` is provided, completed duplicates replay without creating new audit events.
 */
export async function withIdempotentProjectMutation<T>(
  options: IdempotentMutationOptions<T>,
): Promise<{ data: T; replayed: boolean }> {
  const key = options.idempotencyKey?.trim() || null;

  return mutateProject(options.projectId, async (state) => {
    if (key) {
      const check = checkOrBeginIdempotency(state, {
        actorId: options.actorId,
        operation: options.operation,
        key,
        requestHash: options.requestHash,
      });
      if (check.status === "replay") {
        return { data: check.responsePayload as T, replayed: true };
      }
    }

    const { resultRef, data } = await options.execute(state);

    if (key) {
      completeIdempotency(state, {
        actorId: options.actorId,
        operation: options.operation,
        key,
        resultRef,
        responsePayload: data,
      });
    }

    return { data, replayed: false };
  });
}

// ---------------------------------------------------------------------------
// Audit Events & Monotonic Event Sequence
// ---------------------------------------------------------------------------

export function allocateEventSeq(state: ProjectState): number {
  state.project.lastEventSeq += 1;
  return state.project.lastEventSeq;
}

export interface AppendAuditEventInput {
  actorId: string;
  entityType: string;
  entityId: string;
  eventType: string;
  payload?: Record<string, unknown>;
  target: string;
  result: string;
  simulated?: boolean;
}

export function appendAuditEvent(
  state: ProjectState,
  input: AppendAuditEventInput,
): AuditEventRecord {
  const seq = allocateEventSeq(state);
  const record: AuditEventRecord = {
    id: `evt_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    projectId: state.project.id,
    eventSeq: seq,
    actorId: input.actorId,
    entityType: input.entityType,
    entityId: input.entityId,
    eventType: input.eventType,
    payload: input.payload ?? {},
    target: input.target,
    result: input.result,
    simulated: input.simulated ?? false,
    createdAt: new Date().toISOString(),
  };
  state.auditEvents.push(record);
  return record;
}

export function toEventDTO(record: AuditEventRecord): EventDTO {
  return {
    seq: record.eventSeq,
    at: record.createdAt,
    actor: record.actorId,
    action: record.eventType,
    target: record.target,
    result: record.result,
    simulated: record.simulated,
  };
}

// ---------------------------------------------------------------------------
// Project-Scoped Entity Lookups & Snapshot Projection
// ---------------------------------------------------------------------------

export function toProjectSnapshot(state: ProjectState): ProjectSnapshot {
  return {
    project: {
      id: state.project.id,
      name: state.project.name,
      demo: state.project.demo,
      approvalPolicy: state.project.approvalPolicy,
    },
    contracts: structuredClone(state.contracts),
    tasks: structuredClone(state.tasks),
    agents: structuredClone(state.agents),
    changes: structuredClone(state.changes),
    recipients: structuredClone(state.recipients),
    acknowledgements: structuredClone(state.acknowledgements),
    contextRevision: state.project.contextRevision,
  };
}

export function findContractById(state: ProjectState, contractId: string): ContractView | undefined {
  return state.contracts.find((c) => c.id === contractId);
}

export function findChangeById(state: ProjectState, changeId: string): ChangeDTO | undefined {
  return state.changes.find((c) => c.id === changeId);
}

export function findAnalysisById(state: ProjectState, analysisId: string): AnalysisRecord | undefined {
  return state.analyses.find((a) => a.id === analysisId);
}

export function findRecipientById(state: ProjectState, recipientId: string): RecipientDTO | undefined {
  return state.recipients.find((r) => r.id === recipientId);
}

export function findTaskById(state: ProjectState, taskId: string): TaskSnapshot | undefined {
  return state.tasks.find((t) => t.id === taskId);
}

export function findAgentById(state: ProjectState, agentId: string): AgentView | undefined {
  return state.agents.find((a) => a.id === agentId);
}

/** Enforces the `one_approved_change_per_contract` invariant in repository queries. */
export function getApprovedChangeForContract(
  state: ProjectState,
  contractId: string,
): ChangeDTO | undefined {
  return state.changes.find((c) => c.contractId === contractId && c.status === "approved");
}

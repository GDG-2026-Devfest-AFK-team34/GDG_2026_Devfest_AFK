/**
 * Canonical Domain Types for CommonGround (Single Source of Truth — CG-01 / ARC-02).
 *
 * 100% compatible with:
 * - docs/sdd/03_ARCHITECTURE_AND_DATA_SPEC.md §2
 * - origin/feat/frontend src/features/commonground/{types,types-handshake}.ts
 *
 * All layers (REST, MCP, Analysis, Repositories, UI) import status unions and
 * DTO contracts from here. Never duplicate status strings elsewhere.
 */

// ---------------------------------------------------------------------------
// Policy & Actor Enums
// ---------------------------------------------------------------------------

/** manual: owner approves/confirms/activates; auto: policy handles non-blocked paths */
export type ApprovalPolicy = "manual" | "auto";
export type DecidedBy = "human" | "auto_policy";

export type ActorRole = "owner" | "agent";
export type ActorKind = "owner" | "agent";

/** Server-verified authentication context (INV-09: never trusted from client body). */
export interface AuthContext {
  projectId: string;
  actorId: string;
  actorKind: ActorKind;
  role: ActorRole;
  agentId: string | null;
  demo: boolean;
}

// ---------------------------------------------------------------------------
// State Machine Unions (SM-01, SM-02)
// ---------------------------------------------------------------------------

export type ChangeStatus =
  | "draft"
  | "analyzed"
  | "approved"
  | "activated"
  | "rejected"
  | "cancelled";

export type AnalysisState = "idle" | "running" | "succeeded" | "failed" | "stale";

export type RecipientStatus =
  | "pending"
  | "acknowledged"
  | "in_progress"
  | "blocked"
  | "reported"
  | "confirmed";

export type ImpactVerdict = "affected" | "possible" | "no_evidence" | "unknown";

export type ImpactSeverity = "high" | "medium" | "low";

export type FindingDerivedBy = "rule" | "ai" | "hybrid";

export type ReportResolution = "adapted" | "not_applicable";

export type RespondAction = "acknowledge" | "start" | "block" | "resume";

// ---------------------------------------------------------------------------
// Intent / Contract Models (API_CONTRACT | REQUIREMENT)
// ---------------------------------------------------------------------------

export type IntentType = "API_CONTRACT" | "REQUIREMENT";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export const ALLOWED_HTTP_METHODS: readonly HttpMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const;

/** Internal structured API contract format (max schema depth 5, no $ref). */
export interface ContractDocument {
  contractKey: string;
  method: HttpMethod | (string & {});
  path: string;
  description: string;
  responseSchema: Record<string, unknown>;
}

/** Natural-language requirement, business rule, constraint, or technical decision. */
export interface RequirementDocument {
  kind: "requirement";
  contractKey: string;
  statement: string;
  /** Owner-registered search terms for matching task artifacts (scope, not proof). */
  terms?: string[];
}

export type IntentBody = ContractDocument | RequirementDocument;

export function isRequirementDocument(body: IntentBody): body is RequirementDocument {
  return (
    typeof body === "object" &&
    body !== null &&
    "kind" in body &&
    (body as { kind?: unknown }).kind === "requirement"
  );
}

export function isContractDocument(body: IntentBody): body is ContractDocument {
  return !isRequirementDocument(body);
}

// ---------------------------------------------------------------------------
// Task, Snippet & Impact Analysis Models
// ---------------------------------------------------------------------------

export interface SourceSnippet {
  id: string;
  path: string;
  /** LF normalized, internal/trailing whitespace preserved */
  text: string;
  /** Server-computed UTF-8 SHA-256 hex digest of normalized text */
  sha256: string;
  /** UTC ISO 8601 */
  capturedAt: string;
}

export interface ContractReference {
  contractId: string;
  role: "producer" | "consumer";
  selectors: string[];
}

export interface TaskSnapshot {
  id: string;
  ownerAgentId: string;
  title: string;
  description: string;
  revision: number;
  referencesDeclared: boolean;
  contractRefs: ContractReference[];
  snippets: SourceSnippet[];
}

export interface EvidenceCitation {
  sourceId: string;
  sourceHash: string;
  /** 1-based inclusive line number */
  lineStart: number;
  /** 1-based inclusive line number */
  lineEnd: number;
  /** Exact substring of snippet text at lineStart..lineEnd */
  quote: string;
}

export interface ImpactFinding {
  taskId: string;
  verdict: ImpactVerdict;
  /** Priority level — NEVER an uncalibrated LLM confidence % (INV-07) */
  severity: ImpactSeverity;
  reason: string;
  evidence: EvidenceCitation[];
  suggestedActions: string[];
  questions: string[];
  /** Server-computed derivation source */
  derivedBy: FindingDerivedBy;
}

export interface DiffRow {
  path: string;
  before: string | null;
  after: string | null;
  kind: "added" | "removed" | "changed";
}

export interface AnalysisCoverage {
  registeredTaskCount: number;
  analyzedTaskCount: number;
  missingInputTaskIds: string[];
  repositoryScanned: boolean;
}

/** Immutable input snapshot frozen at analysis start (ARC-04 step 2). */
export interface AnalysisSnapshot {
  proposalRevision: number;
  projectContextRevision: number;
  baseVersionId: string;
  proposedBodyHash: string;
  taskRevisions: Record<string, number>;
  analyzedTaskIds: string[];
  repositoryScanned: false;
}

export interface AnalysisDTO {
  id: string;
  changeId: string;
  state: AnalysisState;
  proposalRevision: number;
  summary: string;
  diff: DiffRow[];
  findings: ImpactFinding[];
  coverage: AnalysisCoverage;
  /** Model / rule engine identifier; never hides failures (INV-06) */
  engine: string;
  error?: { code: string; message: string } | null;
  startedAt: string;
  finishedAt: string | null;
}

// ---------------------------------------------------------------------------
// Context Drift & Semantic Handshake Types
// ---------------------------------------------------------------------------

/** Distinguishes real external MCP calls from browser demo replays and seeded data (INV-12). */
export type ActivitySource = "mcp" | "browser_simulated" | "seed";

export interface ContextAck {
  agentId: string;
  intentId: string;
  acknowledgedVersion: number;
  acknowledgedAt: string;
  source: ActivitySource;
}

export type DriftState = "SYNCED" | "STALE" | "UNKNOWN";

export type HandshakeStatus = "ACCEPTED" | "NEEDS_CLARIFICATION" | "OBJECTED";

export type AlignmentVerdict =
  | "ALIGNED"
  | "POSSIBLE_MISUNDERSTANDING"
  | "INSUFFICIENT_EVIDENCE";

/** Advisory understanding alignment check — informational, not proof of correctness. */
export interface AlignmentCheck {
  verdict: AlignmentVerdict;
  reasons: string[];
  missingPoints: string[];
  engine: string;
  checkedAt: string;
}

export interface HandshakeDTO {
  id: string;
  changeId: string;
  recipientId: string;
  agentId: string;
  targetVersion: number;
  understoodIntent: string;
  affectedTasks: string[];
  plannedChanges: string[];
  concerns: string[];
  responseStatus: HandshakeStatus;
  submittedAt: string;
  source: ActivitySource;
  alignment: AlignmentCheck | null;
  humanResolution: { note: string; resolvedAt: string } | null;
}

// ---------------------------------------------------------------------------
// Public API / Snapshot DTOs
// ---------------------------------------------------------------------------

export interface ContractVersion {
  id: string;
  contractId: string;
  version: number;
  body: IntentBody;
  bodyHash?: string;
  parentVersionId?: string | null;
  authorId?: string | null;
  createdAt: string;
  createdByChangeId: string | null;
}

export interface ContractView {
  id: string;
  type?: IntentType;
  key: string;
  name: string;
  activeVersionId: string;
  revision?: number;
  versions: ContractVersion[];
  lastActivatedAt: string | null;
}

export interface AgentView {
  id: string;
  displayName: string;
  scope: string;
  program?: string | null;
  /** True for non-connected demo roles (INV-12) */
  demoRole: boolean;
  /** Explicit activity timestamp only — never inferred online presence */
  lastExplicitActivityAt: string | null;
}

export interface RecipientReport {
  reportHash: string;
  resolution: ReportResolution;
  summary: string;
  changedPaths: string[];
  limitations: string[];
  submittedAt: string;
  /** True when generated via demo replay instead of real MCP client */
  simulated: boolean;
  targetVersionId?: string | null;
}

export interface RecipientDTO {
  id: string;
  changeId: string;
  agentId: string;
  taskIds: string[];
  required: boolean;
  request: string;
  status: RecipientStatus;
  revision: number;
  acknowledgedAt: string | null;
  latestReport: RecipientReport | null;
  confirmedReportHash: string | null;
  confirmedAt: string | null;
  confirmedBy?: DecidedBy;
  reviewNote: string | null;
  blockedReason: string | null;
  /** Explicitly acknowledged intent version number (never mutated by read — INV-05) */
  acknowledgedVersion?: number | null;
  handshake?: HandshakeDTO | null;
  createdAt: string;
}

export interface ChangeDTO {
  id: string;
  projectId: string;
  title: string;
  contractId: string;
  baseVersionId: string;
  proposedBody: IntentBody;
  proposedBodyHash?: string;
  reason: string;
  proposedBy?: string | null;
  status: ChangeStatus;
  revision: number;
  proposalRevision: number;
  latestAnalysisId: string | null;
  approvedVersionId: string | null;
  approvedAnalysisId?: string | null;
  approvedContextRevision?: number | null;
  decidedBy?: DecidedBy;
  activatedBy?: DecidedBy;
  createdAt: string;
  approvedAt: string | null;
  activatedAt: string | null;
  decisionReason: string | null;
}

export interface EventDTO {
  seq: number;
  at: string;
  actor: string;
  action: string;
  target: string;
  result: string;
  simulated: boolean;
}

export interface ProjectSnapshot {
  project: {
    id: string;
    name: string;
    demo: boolean;
    approvalPolicy?: ApprovalPolicy;
  };
  contracts: ContractView[];
  tasks: TaskSnapshot[];
  agents: AgentView[];
  changes: ChangeDTO[];
  recipients: RecipientDTO[];
  acknowledgements?: ContextAck[];
  contextRevision: number;
}

export interface ChangeDetail {
  change: ChangeDTO;
  analysis: AnalysisDTO | null;
  recipients: RecipientDTO[];
  events: EventDTO[];
}

export interface RecipientPlanItem {
  agentId: string;
  taskIds: string[];
  required: boolean;
  request: string;
}

export interface ExcludedFinding {
  taskId: string;
  reason: string;
}

export interface ActivationReadiness {
  ready: boolean;
  blockers: string[];
}

// ---------------------------------------------------------------------------
// Persistence & Operations Records (Repository / Auth Layer)
// ---------------------------------------------------------------------------

export interface ProjectRecord {
  id: string;
  name: string;
  approvalPolicy: ApprovalPolicy;
  contextRevision: number;
  lastEventSeq: number;
  demo: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CredentialRecord {
  id: string;
  projectId: string;
  actorId: string;
  agentId: string | null;
  role: ActorRole;
  /** Server-side HMAC-SHA256 hex digest; raw token is never persisted */
  tokenHash: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export type MutationKeyState = "in_progress" | "completed" | "failed";

export interface MutationKeyRecord {
  projectId: string;
  actorId: string;
  operation: string;
  key: string;
  requestHash: string;
  resultRef: string | null;
  responsePayload?: unknown;
  state: MutationKeyState;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEventRecord {
  id: string;
  projectId: string;
  eventSeq: number;
  actorId: string;
  entityType: string;
  entityId: string;
  eventType: string;
  payload: Record<string, unknown>;
  /** Human-readable projection fields for EventDTO */
  target: string;
  result: string;
  simulated: boolean;
  createdAt: string;
}

export interface AnalysisRecord extends AnalysisDTO {
  projectId: string;
  snapshot: AnalysisSnapshot;
  inputHash: string;
  model: string | null;
  errorCode: string | null;
}

/** Complete project-scoped persistence aggregate stored atomically per projectId. */
export interface ProjectState {
  project: ProjectRecord;
  agents: AgentView[];
  tasks: TaskSnapshot[];
  contracts: ContractView[];
  changes: ChangeDTO[];
  analyses: AnalysisRecord[];
  recipients: RecipientDTO[];
  acknowledgements: ContextAck[];
  credentials: CredentialRecord[];
  mutationKeys: MutationKeyRecord[];
  auditEvents: AuditEventRecord[];
}

// ---------------------------------------------------------------------------
// Scenario & Bootstrap Types
// ---------------------------------------------------------------------------

export type CanonicalScenarioKey = "user-name" | "amount-unit" | "post-delete";

export type ScenarioKeyAlias =
  | CanonicalScenarioKey
  | "user-fullname"
  | "order-amount-unit"
  | "post-delete-permission";

export interface IssuedAgentToken {
  agentId: string;
  displayName: string;
  scope: string;
  token: string;
  credentialId: string;
}

export interface DefaultProposalPreset {
  scenarioKey: CanonicalScenarioKey;
  contractId: string;
  baseVersionId: string;
  title: string;
  proposedBody: IntentBody;
  reason: string;
}

export interface DemoSessionBootstrap {
  projectId: string;
  scenarioKey: CanonicalScenarioKey;
  ownerToken: string;
  ownerCredentialId: string;
  agentTokens: IssuedAgentToken[];
  defaultProposal: DefaultProposalPreset;
  snapshot: ProjectSnapshot;
}

export interface TeamProjectBootstrap {
  projectId: string;
  ownerToken: string;
  ownerCredentialId: string;
  agentTokens: IssuedAgentToken[];
  snapshot: ProjectSnapshot;
}

import { z } from "zod";
import { ContractDocumentSchema, IntentContentSchema, ContractReferenceSchema, SnippetInputSchema, digest, revision, uuid } from "./contracts";
import type { AnalysisResult, AnalysisState, AuthContext, ChangeStatus, IntentContent, IntentType, RecipientStatus, TaskSnapshot } from "./contracts";

const reason = z.string().trim().min(1).max(4000);
export const IdempotencyKeySchema = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
export const RevisionInputSchema = z.strictObject({ expectedRevision: revision });
export const ProposeChangeSchema = z.strictObject({ contractId: uuid, baseVersionId: uuid, proposedBody: IntentContentSchema, reason, title: z.string().trim().min(1).max(200).optional() });
export const EditChangeSchema = RevisionInputSchema.extend({ proposedBody: IntentContentSchema, reason });
export const DecisionSchema = RevisionInputSchema.extend({ reason });
export const ApproveChangeSchema = RevisionInputSchema.extend({ analysisId: uuid, recipientPlan: z.array(z.strictObject({ agentId: uuid, taskIds: z.array(uuid).min(1).max(12), required: z.boolean(), request: reason })).max(12), excludedFindings: z.array(z.strictObject({ taskId: uuid, reason })).max(12).default([]) });
export const HandshakeSchema = z.strictObject({ understoodIntent: reason, affectedTasks: z.array(uuid).max(12), plannedChanges: z.array(reason).max(12), concerns: z.array(reason).max(12), responseStatus: z.enum(["ACCEPTED", "NEEDS_CLARIFICATION", "OBJECTED"]) });
export type SemanticHandshake = z.infer<typeof HandshakeSchema>;
export type AlignmentStatus = "ALIGNED" | "POSSIBLE_MISUNDERSTANDING" | "INSUFFICIENT_EVIDENCE";
export const RespondSchema = z.discriminatedUnion("action", [RevisionInputSchema.extend({ action: z.literal("acknowledge"), targetVersionId: uuid, handshake: HandshakeSchema }), RevisionInputSchema.extend({ action: z.literal("block"), reason }), RevisionInputSchema.extend({ action: z.enum(["start", "resume"]) })]);
export const AcknowledgeIntentSchema = z.strictObject({ versionId: uuid });
const intentIdentity=z.strictObject({key:z.string().regex(/^[a-z][a-z0-9_.-]{0,79}$/),title:z.string().trim().min(1).max(200)});
export const CreateIntentSchema=z.discriminatedUnion("type",[intentIdentity.extend({type:z.literal("API_CONTRACT"),content:ContractDocumentSchema}),intentIdentity.extend({type:z.literal("REQUIREMENT"),content:z.string().trim().min(1).max(12000)})]).refine(v=>v.type!=="API_CONTRACT"||v.key===v.content.contractKey,"Intent key must match contractKey");
export interface IntentDriftDTO { agentId: string; intentId: string; latestVersionId: string; latestVersion: number; acknowledgedVersionId: string | null; acknowledgedVersion: number | null; acknowledgedAt: string | null; status: "SYNCED" | "STALE" | "UNKNOWN" }
export const ReportSchema = RevisionInputSchema.extend({ targetContractVersionId: uuid, resolution: z.enum(["adapted", "not_applicable"]), summary: reason, commitRef: z.string().trim().min(1).max(512).optional(), testCommand: reason.optional(), testOutputExcerpt: reason.optional(), changedPaths: z.array(z.string().min(1).max(512)).max(100), limitations: z.array(reason).max(12) });
export const ConfirmSchema = RevisionInputSchema.extend({ reportHash: digest, note: reason.optional() });
export const RequestChangesSchema = DecisionSchema.extend({ reportHash: digest });
export const ResolveHandshakeSchema = RevisionInputSchema.extend({ note: reason });
export const TaskSchema = z.strictObject({ ownerAgentId: uuid.optional(), title: z.string().trim().min(1).max(200), description: z.string().max(4000), referencesDeclared: z.boolean(), contractRefs: z.array(ContractReferenceSchema).max(24), snippets: z.array(SnippetInputSchema).max(4).refine(xs => new Set(xs.map(x => x.id)).size === xs.length) });
export const PatchTaskSchema = TaskSchema.partial().extend({ expectedRevision: revision });
export const RegisterAgentSchema = z.strictObject({ displayName: z.string().trim().min(1).max(120), program: z.string().trim().min(1).max(120), capabilities: z.array(z.string().max(120)).max(30).optional() });
export const DemoSessionSchema = z.strictObject({ scenarioKey: z.enum(["post-delete-policy", "user-name-to-full-name", "amount-unit"]).default("post-delete-policy") });
export const ConnectSchema = z.strictObject({ token: z.string().min(32).max(512) });
export const LimitSchema = z.coerce.number().int().min(1).max(100).default(50);
export const CursorSchema = z.string().regex(/^(0|[1-9][0-9]{0,18})$/).refine(x => BigInt(x) <= BigInt("9223372036854775807")).default("0");
export const httpStatus = { INVALID_INPUT: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, REVISION_CONFLICT: 409, STALE_ANALYSIS: 409, ACTIVE_VERSION_CHANGED: 409, APPROVED_CHANGE_EXISTS: 409, IDEMPOTENCY_MISMATCH: 409, REQUEST_IN_PROGRESS: 409, RECIPIENTS_NOT_CONFIRMED: 409, CONTEXT_CHANGED: 409, INVALID_STATE: 409, INPUT_TOO_LARGE: 413, UNSUPPORTED_CONTRACT: 422, RATE_LIMITED: 429, INTERNAL_ERROR: 500, AI_OUTPUT_INVALID: 502, AI_UNAVAILABLE: 503, SERVICE_UNAVAILABLE: 503, AI_TIMEOUT: 504 } as const;
export type ErrorCode = keyof typeof httpStatus;
export type Success<T> = { data: T; meta: { requestId: string } };
export type ApiError = { error: { code: ErrorCode; message: string; retryable: boolean; details?: unknown }; meta: { requestId: string } };
export type ProposeChangeInput = z.infer<typeof ProposeChangeSchema>;
export type AnalyzeChangeInput = z.infer<typeof RevisionInputSchema>;
export type ActivateChangeInput = AnalyzeChangeInput;
export type ApproveChangeInput = z.input<typeof ApproveChangeSchema>;
export type ReportInput = z.infer<typeof ReportSchema>;
export interface ChangeDTO { id: string; projectId: string; contractId: string; intentType: IntentType; proposedBy: string; proposerAgentId: string | null; baseVersionId: string; proposedBody: IntentContent; reason: string; revision: number; proposalRevision: number; status: ChangeStatus; approvedVersionId: string | null; approvedAnalysisId: string | null; createdAt: string }
export interface ContractVersionDTO { id: string; contractId: string; versionNo: number; parentVersionId: string | null; body: IntentContent; bodyHash: string; authorId: string; createdAt: string }
export interface ContractDTO { id: string; projectId: string; key: string; title: string; type: IntentType; revision: number; activeVersionId: string; active: ContractVersionDTO; candidate: ContractVersionDTO | null; versions: ContractVersionDTO[] }
export interface RecipientDTO { id: string; changeId: string; agentId: string; required: boolean; status: RecipientStatus; revision: number; taskIds: string[]; request: string; targetContractVersionId: string; report: Omit<ReportInput, "expectedRevision"> | null; reportHash: string | null; confirmedReportHash: string | null; reviewNote: string | null; confirmedBy: string | null; createdAt: string; acknowledgedAt: string | null; reportedAt: string | null; confirmedAt: string | null; handshake: SemanticHandshake | null; handshakeAt: string | null; alignmentStatus: AlignmentStatus | null }
export interface AnalysisDTO { id: string; changeId: string; state: AnalysisState; changeRevision: number; inputHash: string; proposalRevision: number; projectContextRevision: number; baseVersionId: string; model: string | null; result: AnalysisResult | null; errorCode: ErrorCode | null; startedAt: string; finishedAt: string | null }
export interface ApprovalDTO { change: ChangeDTO; activeVersionId: string; candidate: ContractVersionDTO; recipients: RecipientDTO[] }
export interface ChangeDetailDTO { change: ChangeDTO; previousContent: IntentContent; analysis: AnalysisDTO | null; recipients: RecipientDTO[]; activeVersionId: string; activationBlockers: { code: ErrorCode; recipientId?: string }[] }
export interface ContextDTO { projectId: string; name: string; demo: boolean; contextRevision: number; contracts: ContractDTO[]; tasks: TaskSnapshot[]; agents: AgentDTO[]; drift: IntentDriftDTO[] }
export interface AgentDTO { id: string; displayName: string; program: string; lastSeenAt: string | null }
export interface DemoSessionDTO { projectId: string; scenarioKey: z.infer<typeof DemoSessionSchema>["scenarioKey"]; context: ContextDTO; proposal: ProposeChangeInput }
export interface InboxDTO { projectId: string; agentId: string; items: (RecipientDTO & { changeStatus: ChangeStatus; intentType: IntentType; proposedBody: IntentContent; reason: string })[] }
export interface EventsDTO { events: { eventSeq: string; eventType: string; actorId: string; entityType: string; entityId: string; payload: unknown; createdAt: string }[]; nextCursor: string; hasMore: boolean }
export interface ChangeService {
  propose(ctx: AuthContext, input: ProposeChangeInput, key: string): Promise<ChangeDTO>;
  edit(ctx: AuthContext, id: string, input: z.infer<typeof EditChangeSchema>, key: string): Promise<ChangeDTO>;
  analyze(ctx: AuthContext, id: string, input: AnalyzeChangeInput, key: string): Promise<AnalysisDTO>;
  approve(ctx: AuthContext, id: string, input: ApproveChangeInput, key: string): Promise<ApprovalDTO>;
  activate(ctx: AuthContext, id: string, input: ActivateChangeInput, key: string): Promise<ChangeDTO>;
  getChange(ctx: AuthContext, id: string): Promise<ChangeDetailDTO>;
}
export interface RecipientService {
  getInbox(ctx: AuthContext, limit?: number): Promise<InboxDTO>;
  respond(ctx: AuthContext, id: string, input: z.infer<typeof RespondSchema>, key: string): Promise<RecipientDTO>;
  report(ctx: AuthContext, id: string, input: ReportInput, key: string): Promise<RecipientDTO>;
  confirm(ctx: AuthContext, id: string, input: z.infer<typeof ConfirmSchema>, key: string): Promise<RecipientDTO>;
  requestChanges(ctx: AuthContext, id: string, input: z.infer<typeof RequestChangesSchema>, key: string): Promise<RecipientDTO>;
}
export interface ProjectService {
  getContext(ctx: AuthContext): Promise<ContextDTO>;
  getContract(ctx: AuthContext, id: string): Promise<ContractDTO>;
  getEvents(ctx: AuthContext, afterCursor?: string, limit?: number): Promise<EventsDTO>;
  registerAgent(ctx: AuthContext, input: z.infer<typeof RegisterAgentSchema>, key: string): Promise<AgentDTO>;
  createTask(ctx: AuthContext, input: z.infer<typeof TaskSchema>, key: string): Promise<TaskSnapshot>;
  editTask(ctx: AuthContext, id: string, input: z.infer<typeof PatchTaskSchema>, key: string): Promise<TaskSnapshot>;
}
export interface AuthAdapter {
  resolve(request: Request): Promise<AuthContext>;
  startDemo(request: Request, input: z.infer<typeof DemoSessionSchema>, key: string): Promise<{ data: DemoSessionDTO; cookie: string }>;
  connect(request: Request, input: z.infer<typeof ConnectSchema>, key: string): Promise<{ data: { projectId: string }; cookie: string }>;
}

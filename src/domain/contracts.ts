import { z } from "zod";

export const changeStatuses = ["draft", "analyzed", "approved", "activated", "rejected", "cancelled"] as const;
export const analysisStates = ["idle", "running", "succeeded", "failed", "stale"] as const;
export const recipientStatuses = ["pending", "acknowledged", "in_progress", "blocked", "reported", "confirmed"] as const;
export const impactVerdicts = ["affected", "possible", "no_evidence", "unknown"] as const;
export type ChangeStatus = (typeof changeStatuses)[number];
export type AnalysisState = (typeof analysisStates)[number];
export type RecipientStatus = (typeof recipientStatuses)[number];
export type ImpactVerdict = (typeof impactVerdicts)[number];
export const uuid = z.uuid();
export const revision = z.number().int().positive();
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const primitive = z.strictObject({ type: z.enum(["string", "integer", "number", "boolean", "null"]), format: z.string().max(64).optional(), enum: z.array(scalar).min(1).max(100).optional(), description: z.string().max(4000).optional() });
type ObjectNode = { type: "object"; properties: Record<string, SchemaNode>; required?: string[]; additionalProperties?: boolean; description?: string };
export type SchemaNode = ObjectNode | z.infer<typeof primitive>;
function objectAt(depth: number): z.ZodType<ObjectNode> {
  return z.strictObject({ type: z.literal("object"), properties: z.record(z.string().min(1).max(128), depth === 5 ? z.never() : z.union([primitive, z.lazy(() => objectAt(depth + 1))])), required: z.array(z.string()).max(100).optional(), additionalProperties: z.boolean().optional(), description: z.string().max(4000).optional() }).refine(({ properties, required }) => Object.keys(properties).length <= 100 && (!required || new Set(required).size === required.length && required.every(key => Object.hasOwn(properties, key))), "Invalid properties or required fields");
}
export const ContractDocumentSchema = z.strictObject({ contractKey: z.string().regex(/^[a-z][a-z0-9_.-]{0,79}$/), method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]), path: z.string().regex(/^\/(?!\/)[^?#\s]*$/).max(512), description: z.string().max(4000), responseSchema: objectAt(1) });
export type ContractDocument = z.infer<typeof ContractDocumentSchema>;
export const intentTypes = ["API_CONTRACT", "REQUIREMENT"] as const;
export type IntentType = (typeof intentTypes)[number];
export const IntentContentSchema = z.union([ContractDocumentSchema, z.string().trim().min(1).max(12000)]);
export type IntentContent = z.infer<typeof IntentContentSchema>;
export const ContractReferenceSchema = z.strictObject({ contractId: uuid, role: z.enum(["producer", "consumer"]), selectors: z.array(z.string().max(256)).max(50) });
export type ContractReference = z.infer<typeof ContractReferenceSchema>;
export const SnippetInputSchema = z.strictObject({ id: z.string().min(1).max(120), path: z.string().min(1).max(512), text: z.string().min(1).max(4000) });
export type SourceSnippet = z.infer<typeof SnippetInputSchema> & { sha256: string; capturedAt: string };
export interface TaskSnapshot { id: string; ownerAgentId: string; title: string; description: string; revision: number; referencesDeclared: boolean; contractRefs: ContractReference[]; snippets: SourceSnippet[] }
export const EvidenceCitationSchema = z.strictObject({ sourceId: z.string().min(1), sourceHash: digest, lineStart: revision, lineEnd: revision, quote: z.string().min(1).max(4000) }).refine(x => x.lineEnd >= x.lineStart);
export type EvidenceCitation = z.infer<typeof EvidenceCitationSchema>;
export const ImpactFindingSchema = z.strictObject({ taskId: uuid, verdict: z.enum(impactVerdicts), severity: z.enum(["high", "medium", "low"]), reason: z.string().min(1).max(4000), evidence: z.array(EvidenceCitationSchema).max(16), suggestedActions: z.array(z.string().max(1000)).max(12), questions: z.array(z.string().max(1000)).max(12), derivedBy: z.enum(["rule", "ai", "hybrid"]) });
export type ImpactFinding = z.infer<typeof ImpactFindingSchema>;
export interface StructuralChange { path: string; kind: "added" | "removed" | "modified"; before?: unknown; after?: unknown }
interface SnapshotCommon { changeId: string; contractId: string; proposalRevision: number; projectContextRevision: number; baseVersionId: string; proposedBodyHash: string; taskRevisions: { taskId: string; revision: number }[]; analyzedTaskIds: string[]; repositoryScanned: false; reason: string; registeredTasks: TaskSnapshot[] }
export type AnalysisSnapshot = SnapshotCommon & ({ intentType: "API_CONTRACT"; baseContract: ContractDocument; proposedContract: ContractDocument } | { intentType: "REQUIREMENT"; baseContract: string; proposedContract: string });
export interface AnalysisResult { summary: string; findings: ImpactFinding[]; structuralChanges: StructuralChange[]; coverage: { registeredTaskCount: number; analyzedTaskCount: number; missingInputTaskIds: string[]; repositoryScanned: false } }
export type ImpactAnalyzer = (snapshot: AnalysisSnapshot, signal: AbortSignal) => Promise<{ model: string; result: AnalysisResult }>;
export type AuthContext = { projectId: string; actorId: string; demo: boolean } & ({ role: "owner"; actorKind: "human"; agentId: null } | { role: "agent"; actorKind: "agent"; agentId: string; activitySource?: "mcp" | "agent_rest" | "browser_simulated" });

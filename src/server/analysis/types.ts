// CG-01 can adopt these SDD DTOs when the shared domain package is implemented.
export interface ContractDocument {
  contractKey: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  description: string;
  responseSchema: Record<string, unknown>;
}

export interface SourceSnippet {
  id: string;
  path: string;
  text: string;
  sha256: string;
  capturedAt: string;
}

export interface ContractReference {
  contractId: string;
  role: "producer" | "consumer";
  /** JSON Pointers into the active contract. An empty list refers to the whole contract. */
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

export interface AnalysisInput {
  contractId: string;
  proposalRevision: number;
  projectContextRevision: number;
  baseVersionId: string;
  active: ContractDocument | string;
  proposed: ContractDocument | string;
  reason: string;
  tasks: TaskSnapshot[];
}

export interface AnalysisSnapshot {
  proposalRevision: number;
  projectContextRevision: number;
  baseVersionId: string;
  proposedBodyHash: string;
  inputHash: string;
  taskRevisions: Record<string, number>;
  analyzedTaskIds: string[];
  repositoryScanned: false;
}

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type ContractDiff = { path: string } & (
  | { op: "add"; after: JsonValue }
  | { op: "remove"; before: JsonValue }
  | { op: "replace"; before: JsonValue; after: JsonValue }
);

export const verdicts = ["affected", "possible", "no_evidence", "unknown"] as const;
export const severities = ["high", "medium", "low"] as const;
export type ImpactVerdict = (typeof verdicts)[number];

export interface EvidenceCitation {
  sourceId: string;
  sourceHash: string;
  lineStart: number;
  lineEnd: number;
  quote: string;
}

export interface ImpactFinding {
  taskId: string;
  verdict: ImpactVerdict;
  severity: (typeof severities)[number];
  reason: string;
  evidence: EvidenceCitation[];
  suggestedActions: string[];
  questions: string[];
  derivedBy: "rule" | "ai" | "hybrid";
}

export interface TaskCoverage {
  taskId: string;
  referencesDeclared: boolean;
  sourceIds: string[];
  matchedChangePaths: string[];
}

export interface ProposedRecipient {
  agentId: string;
  taskIds: string[];
}

export const errorStatuses = {
  INVALID_INPUT: 400,
  INPUT_TOO_LARGE: 413,
  UNSUPPORTED_CONTRACT: 422,
  AI_OUTPUT_INVALID: 502,
  AI_UNAVAILABLE: 503,
  AI_TIMEOUT: 504,
} as const;

export type AnalysisErrorCode = keyof typeof errorStatuses;

export type AnalysisResult = { diff: ContractDiff[]; coverage: TaskCoverage[] } & (
  | {
      state: "succeeded";
      snapshot: AnalysisSnapshot;
      findings: ImpactFinding[];
      recipientPlan: ProposedRecipient[];
    }
  | {
      state: "failed";
      snapshot: AnalysisSnapshot | null;
      findings: [];
      recipientPlan: [];
      error: { code: AnalysisErrorCode; status: number; message: string; field?: string };
    }
);

export interface ModelRequest {
  systemInstruction: string;
  prompt: string;
  responseSchema: Record<string, unknown>;
}

/** Return parsed structured output for independent verification by the engine. */
export type AnalysisModel = (request: ModelRequest) => Promise<unknown>;

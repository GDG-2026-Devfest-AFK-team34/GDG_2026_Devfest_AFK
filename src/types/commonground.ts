export type AgentRole =
  | "frontend"
  | "backend"
  | "database"
  | "auth"
  | "testing";

export type ApprovalStatus = "pending" | "approved" | "changes_requested";

export type InboxItemStatus =
  | "unread"
  | "accepted"
  | "disputed"
  | "completed";

export type ImpactSeverity = "breaking" | "moderate" | "safe";

/** Which engine produced (or enriched) an analysis. */
export type AnalysisMode = "gemini" | "hybrid-deterministic";

export type RiskLevel = "critical" | "high" | "medium" | "low";

/** Target audience of a scenario preset (B: user scalability). */
export type PresetAudience = "dev-team" | "solo-builder" | "pm-non-dev";

export interface DecisionConflict {
  decisionId: string;
  decisionTitle: string;
  decisionVersion: number;
  rule: string;
  kind: "conflict" | "related";
  reason: string;
  affectedRoles: AgentRole[];
}

/** Heuristic productivity metrics shown to users (C: productivity impact). */
export interface ProductivityMetrics {
  breakingChangesCaught: number;
  agentsNotified: number;
  decisionConflicts: number;
  coordinationMessagesSaved: number;
  minutesSaved: number;
}

export interface Agent {
  id: string;
  name: string;
  role: AgentRole;
  owner: string;
  status: "active" | "idle" | "verifying";
  subscribedPaths: string[];
  keywords: string[];
}

export interface Task {
  id: string;
  title: string;
  agentId: string;
  module: string;
  dependencies: string[];
  status: "in_progress" | "ready" | "needs_update";
  keywords: string[];
}

export interface SharedDecision {
  id: string;
  version: number;
  title: string;
  rule: string;
  rationale: string;
  author: string;
  affectedRoles: AgentRole[];
  tags: string[];
  updatedAt: string;
}

export interface Contract {
  id: string;
  name: string;
  version: string;
  ownerAgentId: string;
  consumerAgentIds: string[];
  schemaBefore: string;
  schemaAfter: string;
  fields: string[];
}

export interface AgentImpact {
  agentId: string;
  agentName: string;
  role: AgentRole;
  severity: ImpactSeverity;
  reason: string;
  suggestedAction: string;
  matchedSignals: string[];
  /** Engine that produced this impact entry. */
  analysisMode?: AnalysisMode;
  /** 0–100 confidence that the severity is correct. */
  confidence?: number;
  /** Concrete code/SQL/checklist patch the affected agent can apply. */
  suggestedPatch?: string;
  /** Short explanation of why this risk level was chosen. */
  riskRationale?: string;
  /** Ordered action checklist (also copied into the inbox item). */
  checklist?: string[];
}

export interface InboxItem {
  id: string;
  proposalId: string;
  targetAgentId: string;
  targetAgentName: string;
  role: AgentRole;
  title: string;
  summary: string;
  actionChecklist: string[];
  status: InboxItemStatus;
  comment?: string;
  verificationReport?: string;
  updatedAt: string;
}

export interface ChangeProposal {
  id: string;
  title: string;
  authorAgentId: string;
  authorLabel: string;
  rationale: string;
  category: "api_contract" | "product_policy" | "shared_decision";
  targetContractId?: string;
  beforeSpec: string;
  afterSpec: string;
  impacts: AgentImpact[];
  inboxItems: InboxItem[];
  approvalStatus: ApprovalStatus;
  analysisMode: "hybrid-local" | "gemini-hybrid";
  createdAt: string;
  /** Normalized engine mode ("gemini" when Gemini enrichment succeeded). */
  engineMode?: AnalysisMode;
  /** Overall 0–100 confidence across non-author impacts. */
  confidence?: number;
  riskLevel?: RiskLevel;
  riskRationale?: string;
  /** Human-readable structural diff lines (e.g. "name → fullName"). */
  diffSummary?: string[];
  decisionConflicts?: DecisionConflict[];
  /** Non-developer follow-ups (marketing, CS, PM) detected from the change. */
  stakeholderNotes?: string[];
  metrics?: ProductivityMetrics;
  /** Why this engine mode was used (e.g. Gemini fallback reason). Never contains secrets. */
  analysisNote?: string;
}

export interface ScenarioPreset {
  id: string;
  badge: string;
  title: string;
  authorAgentId: string;
  category: ChangeProposal["category"];
  rationale: string;
  targetContractId?: string;
  beforeSpec: string;
  afterSpec: string;
  audience?: PresetAudience;
  /** One-line description of what the preset demonstrates. */
  description?: string;
}

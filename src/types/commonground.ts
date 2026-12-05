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
}

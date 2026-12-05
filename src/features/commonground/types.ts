/**
 * 프런트엔드 임시 타입 미러 — docs/development.md 6.2(공통 타입)·10장(REST) 기준.
 *
 * CG-01 공용 타입이 확정되면 이 파일의 선언을 공용 타입 import로 교체한다.
 * 상태 문자열은 이 파일에서만 선언하고 화면별로 중복 선언하지 않는다.
 */

import type { ContextAck, HandshakeDTO } from "./types-handshake";
export * from "./types-handshake";

/** manual: 사람이 승인·확인·활성화 / auto: 정책이 처리하고 예외만 사람에게 */
export type ApprovalPolicy = "manual" | "auto";
export type DecidedBy = "human" | "auto_policy";

export type ChangeStatus = "draft" | "analyzed" | "approved" | "activated" | "rejected" | "cancelled";
export type AnalysisState = "idle" | "running" | "succeeded" | "failed" | "stale";
export type RecipientStatus = "pending" | "acknowledged" | "in_progress" | "blocked" | "reported" | "confirmed";
export type ImpactVerdict = "affected" | "possible" | "no_evidence" | "unknown";
export type ReportResolution = "adapted" | "not_applicable";
export type RespondAction = "acknowledge" | "start" | "block" | "resume";

/** 개발 의도 종류 — API 계약은 의도의 한 종류다 (Product Direction Update §2) */
export type IntentType = "API_CONTRACT" | "REQUIREMENT";
/** 의도 중요도. CORE(핵심 기획 의도)는 자동 진행 정책에서도 사람 승인이 필요하다. MINOR는 자동 진행 가능 */
export type IntentImportance = "CORE" | "MINOR";

/** P0의 작은 내부 규약 형식 (OpenAPI 아님) */
export interface ContractDocument {
  contractKey: string;
  method: string;
  path: string;
  description: string;
  responseSchema: Record<string, unknown>;
}

/** 자연어 요구사항·업무 규칙·제약·기술 결정 */
export interface RequirementDocument {
  kind: "requirement";
  contractKey: string;
  statement: string;
  /** 소유자가 등록한 관련 용어(작업 자료 대조용). 판정 근거가 아니라 검색 범위다. */
  terms?: string[];
}

export type IntentBody = ContractDocument | RequirementDocument;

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
  lineStart: number;
  lineEnd: number;
  quote: string;
}

export interface ImpactFinding {
  taskId: string;
  verdict: ImpactVerdict;
  severity: "high" | "medium" | "low";
  reason: string;
  evidence: EvidenceCitation[];
  suggestedActions: string[];
  questions: string[];
  derivedBy: "rule" | "ai" | "hybrid";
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

/** 변경 전·후 권한 표. 프런트 화면 미리보기와 백엔드 동작 시각화에 함께 쓴다 */
export interface PermissionPreview {
  kind: "permission_matrix";
  /** 예: "게시글 삭제" */
  action: string;
  rows: { role: string; before: boolean; after: boolean; note?: string }[];
}

export interface DecisionBrief {
  /** 한 줄 요약 */
  headline: string;
  /** 진행하면 바뀌는 것 */
  expectedOutcomes: string[];
  /** 진행할 때 확인할 위험·문제점 */
  risks: string[];
  preview?: PermissionPreview | null;
  /** fixture는 "fixture-example". 실제 서버는 모델 정보를 넣는다 */
  engine: string;
}

/**
 * 이 변경에 실제로 적용하는 중요도와 그 이유.
 * level = 등록된 중요도(base)에서 출발해 규칙으로 올라갈 수만 있다 (CORE → MINOR로 낮추는 건 사람만).
 */
export interface ImportanceAssessment {
  level: IntentImportance;
  base: IntentImportance;
  /** 화면에 그대로 보여 줄 판단 이유 */
  reasons: string[];
  /** 규칙으로 MINOR → CORE가 됐으면 true */
  escalated: boolean;
  engine: string;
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
  /** fixture 분석은 "fixture-rule". 실제 서버는 모델 정보를 넣는다. */
  engine: string;
  /** 사람이 결정할 때 보는 요약·예상 결과·위험·미리보기 (없으면 화면에서 분석 결과로만 판단) */
  decisionBrief?: DecisionBrief | null;
  /** 실제 적용 중요도 판정 (없으면 의도에 등록된 중요도로 본다) */
  importance?: ImportanceAssessment | null;
  error?: { code: string; message: string } | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ContractVersion {
  id: string;
  contractId: string;
  version: number;
  body: IntentBody;
  authorId?: string | null;
  createdAt: string;
  createdByChangeId: string | null;
}

/** 개발 의도(Intent). 기존 계약 모델을 재사용한다: type이 없으면 API_CONTRACT로 본다. */
export interface ContractView {
  id: string;
  type?: IntentType;
  /** 없으면 REQUIREMENT는 CORE, API_CONTRACT는 MINOR로 본다 */
  importance?: IntentImportance;
  key: string;
  name: string;
  activeVersionId: string;
  versions: ContractVersion[];
  lastActivatedAt: string | null;
}

export interface AgentView {
  id: string;
  displayName: string;
  scope: string;
  /** 연결되지 않은 데모 역할이면 true */
  demoRole: boolean;
  lastExplicitActivityAt: string | null;
}

export interface RecipientReport {
  reportHash: string;
  resolution: ReportResolution;
  summary: string;
  changedPaths: string[];
  limitations: string[];
  submittedAt: string;
  /** 예시 응답 재현으로 만든 보고 */
  simulated: boolean;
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
  /** 명시적으로 확인한 의도 버전 번호 (조회만으로 채우지 않는다) */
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
  reason: string;
  proposedBy?: string | null;
  status: ChangeStatus;
  revision: number;
  proposalRevision: number;
  latestAnalysisId: string | null;
  approvedVersionId: string | null;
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
  project: { id: string; name: string; demo: boolean; approvalPolicy?: ApprovalPolicy };
  contracts: ContractView[];
  tasks: TaskSnapshot[];
  agents: AgentView[];
  changes: ChangeDTO[];
  recipients: RecipientDTO[];
  /** 에이전트별 의도 버전 확인 기록 (없으면 빈 배열) */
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

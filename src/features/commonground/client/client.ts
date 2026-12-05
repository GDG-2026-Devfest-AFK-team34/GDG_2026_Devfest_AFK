import type {
  ActivationReadiness,
  ApprovalPolicy,
  DecidedBy,
  ChangeDetail,
  ChangeDTO,
  IntentBody,
  IntentImportance,
  ExcludedFinding,
  ProjectSnapshot,
  RecipientDTO,
  RecipientPlanItem,
  RespondAction,
} from "../types";

export type DataSource = "fixture" | "api";

/** 서버 오류 형식(development.md 10.1)을 그대로 보존한다 */
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public retryable: boolean,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ProposeInput {
  projectId: string;
  contractId: string;
  baseVersionId: string;
  proposedBody: IntentBody;
  reason: string;
  title: string;
}

export interface ApproveInput {
  changeId: string;
  analysisId: string;
  expectedRevision: number;
  recipientPlan: RecipientPlanItem[];
  excludedFindings: ExcludedFinding[];
  decidedBy?: DecidedBy;
}

/**
 * 화면은 이 인터페이스만 사용한다.
 * fixture 구현과 실제 REST 구현이 같은 결과 형식을 반환한다.
 */
export interface CommonGroundClient {
  readonly source: DataSource;
  createDemoProject(scenarioKey: string): Promise<{ projectId: string; proposal?: { contractId: string; proposedBody: IntentBody; reason: string } }>;
  getSnapshot(projectId: string): Promise<ProjectSnapshot>;
  getChange(changeId: string): Promise<ChangeDetail>;
  propose(input: ProposeInput): Promise<ChangeDTO>;
  updateProposal(changeId: string, expectedRevision: number, body: IntentBody, reason: string): Promise<ChangeDTO>;
  analyze(changeId: string, expectedRevision: number): Promise<ChangeDetail>;
  approve(input: ApproveInput): Promise<ChangeDetail>;
  reject(changeId: string, expectedRevision: number, reason: string): Promise<ChangeDetail>;
  activate(changeId: string, expectedRevision: number, by?: DecidedBy): Promise<ChangeDetail>;
  /** 프로젝트 진행 방식 (사람 승인 / 자동 진행) */
  setApprovalPolicy(projectId: string, policy: ApprovalPolicy): Promise<void>;
  /** owner 전용: 의도에 등록된 중요도 지정. 낮추는(CORE → MINOR) 것은 사람만 할 수 있다 */
  setIntentImportance(projectId: string, intentId: string, importance: IntentImportance): Promise<void>;
  getActivationReadiness(changeId: string): Promise<ActivationReadiness>;
  confirm(recipientId: string, expectedRevision: number, reportHash: string, note: string, by?: DecidedBy): Promise<RecipientDTO>;
  requestChanges(recipientId: string, expectedRevision: number, reason: string): Promise<RecipientDTO>;
  /** 사람이 확인 요청·이의에 답을 남긴다 (담당자 확인·활성화와 별개) */
  resolveHandshake(recipientId: string, expectedRevision: number, note: string): Promise<RecipientDTO>;
  /** fixture 전용: 예시 응답 재현 (실제 에이전트 응답이 아님) */
  simulateRespond?(recipientId: string, action: RespondAction): Promise<RecipientDTO>;
  simulateReport?(recipientId: string): Promise<RecipientDTO>;
  /** fixture 전용: 이해 내용·적용 계획 예시 제출 (실제 MCP respond_to_change 아님) */
  simulateHandshake?(recipientId: string): Promise<RecipientDTO>;
}

export function getDataSource(): DataSource {
  return process.env.NEXT_PUBLIC_CG_DATA_SOURCE === "api" ? "api" : "fixture";
}

export function errorMessage(err: unknown): { title: string; detail: string; retryable: boolean } {
  if (err instanceof ApiError) {
    return { title: err.message, detail: `${err.code} · HTTP ${err.status}`, retryable: err.retryable };
  }
  if (err instanceof Error) return { title: err.message, detail: err.name, retryable: true };
  return { title: "알 수 없는 오류가 발생했습니다.", detail: String(err), retryable: true };
}

import type {
  ActivationReadiness,
  ChangeDetail,
  ChangeDTO,
  ContractDocument,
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
  proposedBody: ContractDocument;
  reason: string;
  title: string;
}

export interface ApproveInput {
  changeId: string;
  analysisId: string;
  expectedRevision: number;
  recipientPlan: RecipientPlanItem[];
  excludedFindings: ExcludedFinding[];
}

/**
 * 화면은 이 인터페이스만 사용한다.
 * fixture 구현과 실제 REST 구현이 같은 결과 형식을 반환한다.
 */
export interface CommonGroundClient {
  readonly source: DataSource;
  createDemoProject(scenarioKey: string): Promise<{ projectId: string }>;
  getSnapshot(projectId: string): Promise<ProjectSnapshot>;
  getChange(changeId: string): Promise<ChangeDetail>;
  propose(input: ProposeInput): Promise<ChangeDTO>;
  updateProposal(changeId: string, expectedRevision: number, body: ContractDocument, reason: string): Promise<ChangeDTO>;
  analyze(changeId: string, expectedRevision: number): Promise<ChangeDetail>;
  approve(input: ApproveInput): Promise<ChangeDetail>;
  reject(changeId: string, expectedRevision: number, reason: string): Promise<ChangeDetail>;
  activate(changeId: string, expectedRevision: number): Promise<ChangeDetail>;
  getActivationReadiness(changeId: string): Promise<ActivationReadiness>;
  confirm(recipientId: string, expectedRevision: number, reportHash: string, note: string): Promise<RecipientDTO>;
  requestChanges(recipientId: string, expectedRevision: number, reason: string): Promise<RecipientDTO>;
  /** fixture 전용: 예시 응답 재현 (실제 에이전트 응답이 아님) */
  simulateRespond?(recipientId: string, action: RespondAction): Promise<RecipientDTO>;
  simulateReport?(recipientId: string): Promise<RecipientDTO>;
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

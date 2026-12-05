/**
 * Context Drift · Semantic Handshake 타입 (Product Direction Update §4–5).
 * 백엔드 공용 타입 확정 시 교체한다. 확인·계획·보고·사람 확인은 서로 다른 상태다.
 */

/** 활동 출처: 외부 에이전트(MCP 호출)와 브라우저 예시 재현을 구분한다 */
export type ActivitySource = "mcp" | "browser_simulated" | "seed";

/** 에이전트가 특정 의도 버전을 명시적으로 확인한 기록 */
export interface ContextAck {
  agentId: string;
  intentId: string;
  acknowledgedVersion: number;
  acknowledgedAt: string;
  source: ActivitySource;
}

export type DriftState = "SYNCED" | "STALE" | "UNKNOWN";

export type HandshakeStatus = "ACCEPTED" | "NEEDS_CLARIFICATION" | "OBJECTED";
export type AlignmentVerdict = "ALIGNED" | "POSSIBLE_MISUNDERSTANDING" | "INSUFFICIENT_EVIDENCE";

/** AI(또는 fixture 규칙)의 이해 일치 판단 — 참고용이며 정확성 증명이 아니다 */
export interface AlignmentCheck {
  verdict: AlignmentVerdict;
  reasons: string[];
  missingPoints: string[];
  engine: string;
  checkedAt: string;
}

/** Semantic Handshake: 변경 이해 내용과 적용 계획 */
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
  /** 사람이 확인 요청·이의를 검토하고 남긴 답 */
  humanResolution: { note: string; resolvedAt: string } | null;
}

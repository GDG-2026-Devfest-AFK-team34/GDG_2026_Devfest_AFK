/**
 * 개발 의도(Intent) 공통 도우미 — API 계약과 자연어 요구사항을 같은 버전·변경 모델로 다룬다.
 * Context Drift 계산은 서버가 같은 규칙으로 제공할 수 있도록 순수 함수로 둔다.
 */
import type {
  AnalysisDTO, ActivitySource, ContextAck, HandshakeDTO, ContractDocument, ContractView, DriftState, IntentBody, IntentImportance, IntentType, ProjectSnapshot, RequirementDocument,
} from "./types";

export const intentType = (c: Pick<ContractView, "type"> | null | undefined): IntentType => c?.type ?? "API_CONTRACT";

/** 핵심 기획 의도는 사람 승인, 일반 의도는 자동 진행 가능 */
export const intentImportance = (c: Pick<ContractView, "type" | "importance"> | null | undefined): IntentImportance =>
  c?.importance ?? (intentType(c) === "REQUIREMENT" ? "CORE" : "MINOR");

/** 이 변경에 실제로 적용하는 중요도: 분석의 판정이 있으면 그것, 없으면 등록된 중요도 */
export const effectiveImportance = (analysis: Pick<AnalysisDTO, "importance"> | null | undefined, c: Pick<ContractView, "type" | "importance"> | null | undefined): IntentImportance =>
  analysis?.importance?.level ?? intentImportance(c);

export const IMPORTANCE_LABEL: Record<IntentImportance, { label: string; hint: string }> = {
  CORE: { label: "핵심 의도 · 사람 승인", hint: "기획 방향을 바꾸는 의도입니다. 자동 진행 정책에서도 사람이 한 번 승인해야 반영됩니다." },
  MINOR: { label: "일반 의도 · 자동 진행", hint: "세부 구현 의도입니다. 자동 진행 정책에서는 분석 후 바로 영향 대상에게 전달됩니다." },
};

export function isRequirement(body: IntentBody | null | undefined): body is RequirementDocument {
  return !!body && (body as RequirementDocument).kind === "requirement";
}

/** 편집기·화면에 보여 줄 원문 */
export function bodyToText(body: IntentBody): string {
  return isRequirement(body) ? body.statement : JSON.stringify(body, null, 2);
}

export function parseContract(text: string): { value: ContractDocument | null; error: string | null } {
  try {
    const v = JSON.parse(text) as ContractDocument;
    for (const k of ["contractKey", "method", "path", "description", "responseSchema"] as const) {
      if (!(k in v)) return { value: null, error: `필수 항목 "${k}"이(가) 없습니다.` };
    }
    if (text.includes('"$ref"')) return { value: null, error: "$ref는 P0에서 지원하지 않습니다." };
    return { value: v, error: null };
  } catch (e) {
    return { value: null, error: `JSON 형식 오류: ${(e as Error).message}` };
  }
}

/** 의도 종류에 맞게 편집기 입력을 해석한다. 요구사항은 기존 본문의 key·용어를 유지한다. */
export function parseIntentText(base: IntentBody | null, text: string): { value: IntentBody | null; error: string | null } {
  if (isRequirement(base)) {
    const statement = text.trim();
    if (!statement) return { value: null, error: "요구사항 문장을 입력하세요." };
    return { value: { ...base, statement }, error: null };
  }
  return parseContract(text);
}

export const INTENT_TYPE_LABEL: Record<IntentType, string> = {
  API_CONTRACT: "API 계약",
  REQUIREMENT: "요구사항",
};

export const DRIFT: Record<DriftState, { label: string; tone: "success" | "warning" | "unknown"; hint: string }> = {
  SYNCED: { label: "SYNCED · 최신 확인", tone: "success", hint: "최신 승인 버전을 명시적으로 확인했습니다. 구현 완료를 뜻하지 않습니다." },
  STALE: { label: "STALE · 승인본 미확인", tone: "warning", hint: "이전 버전만 확인했고 최신 승인본은 아직 확인하지 않았습니다." },
  UNKNOWN: { label: "UNKNOWN · 확인 기록 없음", tone: "unknown", hint: "어떤 버전도 명시적으로 확인하지 않았습니다. 조회 기록은 확인으로 보지 않습니다." },
};

export const SOURCE_LABEL: Record<ActivitySource, string> = {
  mcp: "외부 에이전트 (MCP)",
  browser_simulated: "예시 응답 재현 (브라우저)",
  seed: "예시 초기 데이터",
};

export interface DriftRow {
  agentId: string;
  intentId: string;
  state: DriftState;
  acknowledged: ContextAck | null;
  latestVersion: number;
  activeVersion: number;
  /** 최신 승인 버전이 아직 활성화 전 후보인지 */
  latestIsCandidate: boolean;
}

/**
 * 최신 적용 대상 버전 = 승인(또는 활성화)된 버전 중 가장 높은 번호.
 * 초안·분석 단계 제안은 포함하지 않는다. 승인 후보는 "활성화 전"으로 따로 표시한다.
 */
export function latestApprovedVersion(snapshot: ProjectSnapshot, intent: ContractView) {
  const active = intent.versions.find((v) => v.id === intent.activeVersionId);
  const valid = intent.versions.filter((v) => {
    if (v.id === intent.activeVersionId || !v.createdByChangeId) return true;
    const st = snapshot.changes.find((c) => c.id === v.createdByChangeId)?.status;
    return st === "approved" || st === "activated";
  });
  const latest = valid.reduce((m, v) => (v.version > m.version ? v : m), active ?? valid[0]);
  return { latest, active, latestIsCandidate: !!latest && latest.id !== intent.activeVersionId };
}

/** 의도마다 관련 에이전트(작업 참조 또는 수신함 대상)의 확인 버전을 비교한다 */
export function computeDrift(snapshot: ProjectSnapshot): DriftRow[] {
  const acks = snapshot.acknowledgements ?? [];
  const rows: DriftRow[] = [];
  for (const intent of snapshot.contracts) {
    const { latest, active, latestIsCandidate } = latestApprovedVersion(snapshot, intent);
    if (!latest) continue;
    const changeIds = new Set(snapshot.changes.filter((c) => c.contractId === intent.id).map((c) => c.id));
    const agentIds = new Set<string>([
      ...snapshot.tasks.filter((t) => t.contractRefs.some((r) => r.contractId === intent.id)).map((t) => t.ownerAgentId),
      ...snapshot.recipients.filter((r) => changeIds.has(r.changeId)).map((r) => r.agentId),
    ]);
    for (const agentId of agentIds) {
      const mine = acks.filter((a) => a.agentId === agentId && a.intentId === intent.id);
      const ack = mine.reduce<ContextAck | null>((m, a) => (!m || a.acknowledgedVersion > m.acknowledgedVersion ? a : m), null);
      const state: DriftState = !ack ? "UNKNOWN" : ack.acknowledgedVersion >= latest.version ? "SYNCED" : "STALE";
      rows.push({ agentId, intentId: intent.id, state, acknowledged: ack, latestVersion: latest.version, activeVersion: active?.version ?? latest.version, latestIsCandidate });
    }
  }
  return rows;
}

/** 사람의 답이 필요한 Handshake: 확인 요청·이의 또는 오해 가능성 (답변 전까지) */
export function handshakeNeedsHuman(hs: HandshakeDTO | null | undefined): boolean {
  if (!hs || hs.humanResolution) return false;
  return hs.responseStatus !== "ACCEPTED" || hs.alignment?.verdict === "POSSIBLE_MISUNDERSTANDING";
}

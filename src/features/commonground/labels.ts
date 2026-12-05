import type { AnalysisState, ChangeStatus, ImpactVerdict, RecipientStatus } from "./types";

/** 색은 보조 수단 — 모든 상태는 텍스트와 함께 표시한다 (design.md 5·7장) */
export type Tone = "neutral" | "teal" | "warning" | "danger" | "success" | "navy" | "unknown";

export const CHANGE_STATUS: Record<ChangeStatus, { label: string; tone: Tone }> = {
  draft: { label: "초안", tone: "neutral" },
  analyzed: { label: "분석 완료", tone: "teal" },
  approved: { label: "승인됨", tone: "navy" },
  activated: { label: "활성화됨", tone: "success" },
  rejected: { label: "거절됨", tone: "danger" },
  cancelled: { label: "취소됨", tone: "neutral" },
};

export const ANALYSIS_STATE: Record<AnalysisState, { label: string; tone: Tone }> = {
  idle: { label: "분석 전", tone: "neutral" },
  running: { label: "분석 중", tone: "teal" },
  succeeded: { label: "분석 완료", tone: "teal" },
  failed: { label: "분석 실패", tone: "danger" },
  stale: { label: "재분석 필요", tone: "warning" },
};

export const RECIPIENT_STATUS: Record<RecipientStatus, { label: string; tone: Tone }> = {
  pending: { label: "응답 대기", tone: "neutral" },
  acknowledged: { label: "수신 확인", tone: "teal" },
  in_progress: { label: "대응 중", tone: "teal" },
  blocked: { label: "차단됨", tone: "danger" },
  reported: { label: "결과 보고", tone: "warning" },
  confirmed: { label: "담당자 확인", tone: "success" },
};

export const VERDICT: Record<ImpactVerdict, { label: string; tone: Tone; hint: string }> = {
  affected: { label: "수정 영향 확인", tone: "danger", hint: "등록된 참조와 구조 변경 또는 코드 근거가 직접 연결" },
  possible: { label: "영향 가능성", tone: "warning", hint: "의미상 관련되지만 추가 확인 필요" },
  unknown: { label: "자료 부족", tone: "unknown", hint: "의존성 선언·코드·작업 설명이 부족" },
  no_evidence: { label: "등록 정보에서 연관 미발견", tone: "neutral", hint: "제공된 범위의 자료에서 직접 연결을 찾지 못함 (전체 무영향 판정 아님)" },
};

export const VERDICT_ORDER: ImpactVerdict[] = ["affected", "possible", "unknown", "no_evidence"];

export const DIFF_KIND: Record<"added" | "removed" | "changed", string> = {
  added: "추가",
  removed: "삭제",
  changed: "수정",
};

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "아직 없음";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "아직 없음";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

import type { Contract, SharedDecision } from "@/types/commonground";

export function buildAgentsMarkdown(decisions: SharedDecision[], contracts: Contract[]): string {
  return [
    "# AGENTS.md (Exported from CommonGround)",
    "",
    "> Git synchronizes code. CommonGround synchronizes intent.",
    "",
    "## Shared Decisions",
    ...decisions.map(
      (d) =>
        `- [v${d.version}] **${d.title}**: ${d.rule}\n  - 이유: ${d.rationale}\n  - 대상: ${d.affectedRoles.join(", ")}`
    ),
    "",
    "## Active Contracts",
    ...contracts.map(
      (c) => `- **${c.name}** (${c.version}): fields [${c.fields.join(", ")}]`
    ),
    "",
    "## Agent Protocol",
    "1. 변경 전 `get_shared_context`로 결정·계약을 확인한다.",
    "2. 계약/정책 변경은 `propose_change` → `analyze_impact`로 영향 범위를 먼저 공유한다.",
    "3. 인박스 요청은 수정·검증 후 `report_completion`으로 보고한다.",
    "",
  ].join("\n");
}

const str = (description: string) => ({ type: "string", description });

export function buildMcpToolsJson(): string {
  const tools = [
    {
      name: "get_shared_context",
      description: "공유 결정(Shared Memory)과 활성 API 계약을 조회합니다.",
      inputSchema: { type: "object", properties: { role: str("요청 에이전트 역할") } },
    },
    {
      name: "propose_change",
      description: "API 계약/정책/공유 규칙 변경 제안을 등록합니다.",
      inputSchema: {
        type: "object",
        properties: {
          title: str("변경 제목"),
          category: { type: "string", enum: ["api_contract", "product_policy", "shared_decision"] },
          rationale: str("변경 의도"),
          beforeSpec: str("변경 전 스펙"),
          afterSpec: str("변경 후 스펙"),
        },
        required: ["title", "afterSpec"],
      },
    },
    {
      name: "analyze_impact",
      description: "제안의 영향 에이전트·심각도·권장 조치를 계산합니다.",
      inputSchema: { type: "object", properties: { proposalId: str("제안 ID") }, required: ["proposalId"] },
    },
    {
      name: "get_inbox",
      description: "특정 에이전트에게 전달된 수정 요청 목록을 가져옵니다.",
      inputSchema: { type: "object", properties: { agentId: str("에이전트 ID") }, required: ["agentId"] },
    },
    {
      name: "acknowledge_task",
      description: "인박스 요청을 수락하거나 코멘트와 함께 이의를 제기합니다.",
      inputSchema: {
        type: "object",
        properties: {
          inboxItemId: str("인박스 항목 ID"),
          decision: { type: "string", enum: ["accept", "dispute"] },
          comment: str("이의 사유"),
        },
        required: ["inboxItemId", "decision"],
      },
    },
    {
      name: "report_completion",
      description: "수정 및 검증(타입/테스트) 결과를 보고합니다.",
      inputSchema: {
        type: "object",
        properties: { inboxItemId: str("인박스 항목 ID"), verificationReport: str("검증 결과 요약") },
        required: ["inboxItemId", "verificationReport"],
      },
    },
    {
      name: "record_decision",
      description: "팀 합의 규칙을 버전과 함께 Shared Memory에 기록합니다.",
      inputSchema: {
        type: "object",
        properties: { title: str("결정 제목"), rule: str("규칙"), rationale: str("이유") },
        required: ["title", "rule"],
      },
    },
  ];
  return JSON.stringify({ server: "commonground-mcp", version: "1.0.0", tools }, null, 2);
}

/** Copy to clipboard (best-effort) and trigger a file download. Never throws. */
export async function copyAndDownload(filename: string, content: string, mime: string) {
  let copied = false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(content);
      copied = true;
    }
  } catch {
    copied = false;
  }
  try {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Download unsupported — clipboard result still reported.
  }
  return copied;
}

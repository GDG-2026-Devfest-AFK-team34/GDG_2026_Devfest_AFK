import { NextResponse } from "next/server";
import { analyzeChangeImpactWithAI } from "@/lib/gemini";
import {
  INITIAL_AGENTS,
  INITIAL_CONTRACTS,
  INITIAL_SHARED_DECISIONS,
  INITIAL_TASKS,
} from "@/data/seed";
import {
  asAgents,
  asCategory,
  asContracts,
  asDecisions,
  asTasks,
  isObj,
  str,
} from "@/lib/request-guards";

/**
 * POST /api/analyze
 * Body: { title, afterSpec, beforeSpec?, authorAgentId?, category?, rationale?, targetContractId?,
 *         decisions?, contracts?, agents?, tasks? }  (lists fall back to seed data)
 * Returns: { proposal, analysisMode: "gemini" | "hybrid-deterministic" }
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON 본문을 해석할 수 없습니다." }, { status: 400 });
  }
  if (!isObj(body)) {
    return NextResponse.json({ error: "요청 본문은 JSON 객체여야 합니다." }, { status: 400 });
  }

  const title = str(body.title, 300)?.trim();
  const afterSpec = str(body.afterSpec);
  if (!title || !afterSpec?.trim()) {
    return NextResponse.json(
      { error: "변경 제목(title)과 변경 후 내용(afterSpec)을 입력해주세요." },
      { status: 400 }
    );
  }

  try {
    const proposal = await analyzeChangeImpactWithAI({
      title,
      authorAgentId: str(body.authorAgentId, 100) ?? "agent-be",
      category: asCategory(body.category) ?? "api_contract",
      rationale: str(body.rationale, 1000)?.trim() || "개발 의도 및 인터페이스 일관성 유지",
      targetContractId: str(body.targetContractId, 100),
      beforeSpec: str(body.beforeSpec) ?? "",
      afterSpec,
      agents: asAgents(body.agents, INITIAL_AGENTS),
      tasks: asTasks(body.tasks, INITIAL_TASKS),
      contracts: asContracts(body.contracts, INITIAL_CONTRACTS),
      decisions: asDecisions(body.decisions, INITIAL_SHARED_DECISIONS),
    });
    return NextResponse.json({ proposal, analysisMode: proposal.engineMode ?? "hybrid-deterministic" });
  } catch {
    return NextResponse.json({ error: "요청을 처리하는 중 오류가 발생했습니다." }, { status: 500 });
  }
}

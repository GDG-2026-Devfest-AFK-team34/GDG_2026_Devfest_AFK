import { NextResponse } from "next/server";
import { analyzeChangeImpact } from "@/lib/impact-engine";
import {
  INITIAL_AGENTS,
  INITIAL_CONTRACTS,
  INITIAL_SHARED_DECISIONS,
  INITIAL_TASKS,
} from "@/data/seed";
import type { ChangeProposal } from "@/types/commonground";

interface AnalyzeRequestBody {
  title?: string;
  authorAgentId?: string;
  category?: ChangeProposal["category"];
  rationale?: string;
  targetContractId?: string;
  beforeSpec?: string;
  afterSpec?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as AnalyzeRequestBody;
    if (!body.title?.trim() || !body.afterSpec?.trim()) {
      return NextResponse.json(
        { error: "변경 제목(title)과 변경 후 내용(afterSpec)을 입력해주세요." },
        { status: 400 }
      );
    }

    const proposal = analyzeChangeImpact({
      title: body.title.trim(),
      authorAgentId: body.authorAgentId ?? "agent-be",
      category: body.category ?? "api_contract",
      rationale: body.rationale?.trim() || "개발 의도 및 인터페이스 일관성 유지",
      targetContractId: body.targetContractId,
      beforeSpec: body.beforeSpec ?? "",
      afterSpec: body.afterSpec,
      agents: INITIAL_AGENTS,
      tasks: INITIAL_TASKS,
      contracts: INITIAL_CONTRACTS,
      decisions: INITIAL_SHARED_DECISIONS,
    });

    return NextResponse.json({ proposal });
  } catch {
    return NextResponse.json(
      { error: "요청을 처리하는 중 오류가 발생했습니다." },
      { status: 400 }
    );
  }
}

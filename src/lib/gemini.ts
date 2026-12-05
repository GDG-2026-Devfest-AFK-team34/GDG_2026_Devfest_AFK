import type { AgentImpact, ChangeProposal, ImpactSeverity, RiskLevel } from "@/types/commonground";
import {
  analyzeChangeImpact,
  buildInboxItems,
  summarizeRisk,
  type AnalyzeInput,
} from "./impact-engine";
import { buildChecklist, buildSuggestedPatch } from "./engine/patches";
import { computeSpecDiffDeep } from "./engine/diff";
import { normalize } from "./engine/lexicon";

export const GEMINI_MODEL = "gemini-2.5-flash";
export const GEMINI_TIMEOUT_MS = 8000;
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

interface GeminiImpact {
  agentId: string;
  severity: ImpactSeverity;
  reason: string;
  suggestedAction: string;
  confidence: number;
}
interface GeminiResult {
  summary: string;
  riskLevel?: RiskLevel;
  impacts: GeminiImpact[];
}

const SEVERITIES: ImpactSeverity[] = ["safe", "moderate", "breaking"];
const RISKS: RiskLevel[] = ["low", "medium", "high", "critical"];

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    riskLevel: { type: "STRING", enum: RISKS },
    impacts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          agentId: { type: "STRING" },
          severity: { type: "STRING", enum: SEVERITIES },
          reason: { type: "STRING" },
          suggestedAction: { type: "STRING" },
          confidence: { type: "INTEGER" },
        },
        required: ["agentId", "severity", "reason", "suggestedAction", "confidence"],
      },
    },
  },
  required: ["summary", "impacts"],
};

export function isGeminiConfigured(): boolean {
  return typeof process !== "undefined" && Boolean(process.env.GEMINI_API_KEY?.trim());
}

function buildPrompt(input: AnalyzeInput, base: ChangeProposal): string {
  const context = {
    change: {
      title: input.title,
      category: input.category,
      rationale: input.rationale,
      beforeSpec: input.beforeSpec.slice(0, 2000),
      afterSpec: input.afterSpec.slice(0, 2000),
    },
    agents: input.agents.map((a) => ({
      id: a.id,
      role: a.role,
      name: a.name,
      tasks: input.tasks.filter((t) => t.agentId === a.id).map((t) => t.title),
    })),
    sharedDecisions: input.decisions.map((d) => ({ id: d.id, title: d.title, rule: d.rule, roles: d.affectedRoles })),
    deterministicImpacts: base.impacts.map((i) => ({ agentId: i.agentId, severity: i.severity, signals: i.matchedSignals })),
    author: input.authorAgentId,
  };
  return [
    "You are CommonGround's semantic Impact Engine for teams of AI coding agents and 1-2 person builders.",
    "Given a proposed change, decide for EACH agent whether it is breaking, moderate or safe, using semantic understanding",
    "(renamed fields, type changes, auth/session, pricing policy, shared-decision conflicts). The author is always safe.",
    "Write reason/suggestedAction/summary in concise Korean (<= 2 sentences each). confidence is 0-100.",
    JSON.stringify(context),
  ].join("\n");
}

function parseResult(raw: unknown): GeminiResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.impacts)) return null;
  const impacts: GeminiImpact[] = [];
  for (const item of r.impacts) {
    if (!item || typeof item !== "object") continue;
    const i = item as Record<string, unknown>;
    if (typeof i.agentId !== "string" || !SEVERITIES.includes(i.severity as ImpactSeverity)) continue;
    impacts.push({
      agentId: i.agentId,
      severity: i.severity as ImpactSeverity,
      reason: String(i.reason ?? "").slice(0, 500),
      suggestedAction: String(i.suggestedAction ?? "").slice(0, 300),
      confidence: Math.max(0, Math.min(100, Math.round(Number(i.confidence) || 60))),
    });
  }
  return {
    summary: String(r.summary ?? "").slice(0, 600),
    riskLevel: RISKS.includes(r.riskLevel as RiskLevel) ? (r.riskLevel as RiskLevel) : undefined,
    impacts,
  };
}

async function callGemini(prompt: string, apiKey: string): Promise<GeminiResult | null> {
  const model = process.env.GEMINI_MODEL?.trim() || GEMINI_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const endpoint = process.env.GEMINI_API_BASE?.trim().replace(/\/$/, "") || ENDPOINT;
    const res = await fetch(`${endpoint}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return text ? parseResult(JSON.parse(text)) : null;
  } finally {
    clearTimeout(timer);
  }
}

const rank = (s: ImpactSeverity) => SEVERITIES.indexOf(s);

/** Safety-first merge: Gemini may escalate severity or add context, never silently hide an impact. */
function mergeImpacts(input: AnalyzeInput, base: ChangeProposal, ai: GeminiResult): AgentImpact[] {
  const text = normalize(`${input.title} ${input.rationale} ${input.beforeSpec} ${input.afterSpec}`);
  const ctx = { title: input.title, text, diff: computeSpecDiffDeep(input.beforeSpec, input.afterSpec, input.title) };
  return base.impacts.map((det) => {
    const gem = ai.impacts.find((g) => g.agentId === det.agentId);
    if (!gem || det.agentId === input.authorAgentId) return det;
    const agent = input.agents.find((a) => a.id === det.agentId);
    const severity = rank(gem.severity) > rank(det.severity) ? gem.severity : det.severity;
    const agree = gem.severity === det.severity;
    const confidence = Math.min(99, Math.round(((det.confidence ?? 60) + gem.confidence) / 2) + (agree ? 6 : 0));
    const escalatedFromSafe = det.severity === "safe" && severity !== "safe";
    const action = gem.suggestedAction || det.suggestedAction;
    return {
      ...det,
      severity,
      reason: gem.reason || det.reason,
      suggestedAction: escalatedFromSafe ? action : det.suggestedAction,
      matchedSignals: [...det.matchedSignals, agree ? "Gemini 의미 분석 일치" : `Gemini 의미 분석(${gem.severity})`],
      analysisMode: "gemini",
      confidence,
      riskRationale: `${det.riskRationale ?? ""} · Gemini: ${gem.severity}${agree ? " (일치)" : ""}`.trim(),
      suggestedPatch: det.suggestedPatch ?? (agent && severity !== "safe" ? buildSuggestedPatch(agent, ctx) : undefined),
      checklist: det.checklist ?? (agent && severity !== "safe" ? buildChecklist(agent, action) : undefined),
    };
  });
}

/**
 * Gemini-enriched impact analysis. Uses Gemini 2.5 Flash (structured JSON output,
 * 8s timeout) only when GEMINI_API_KEY is set; otherwise — or on ANY failure —
 * returns the deterministic hybrid result. Never throws.
 */
export async function analyzeChangeImpactWithAI(input: AnalyzeInput): Promise<ChangeProposal> {
  const base = analyzeChangeImpact(input);
  const apiKey = typeof process !== "undefined" ? process.env.GEMINI_API_KEY?.trim() : undefined;
  if (!apiKey) {
    return { ...base, analysisNote: "GEMINI_API_KEY 미설정 — 결정적 하이브리드 엔진(JSON diff·계약·키워드·공유 결정)으로 분석" };
  }
  try {
    const ai = await callGemini(buildPrompt(input, base), apiKey);
    if (!ai || ai.impacts.length === 0) {
      return { ...base, analysisNote: "Gemini 응답을 사용할 수 없어 결정적 하이브리드 엔진 결과를 사용" };
    }
    const impacts = mergeImpacts(input, base, ai);
    const summary = summarizeRisk(impacts, base.decisionConflicts ?? []);
    const riskLevel = ai.riskLevel && RISKS.indexOf(ai.riskLevel) > RISKS.indexOf(summary.riskLevel) ? ai.riskLevel : summary.riskLevel;
    return {
      ...base,
      ...summary,
      riskLevel,
      riskRationale: ai.summary ? `${ai.summary} (${summary.riskRationale})` : summary.riskRationale,
      impacts,
      inboxItems: buildInboxItems(base.id, input.title, impacts, base.createdAt),
      analysisMode: "gemini-hybrid",
      engineMode: "gemini",
      analysisNote: `Gemini(${process.env.GEMINI_MODEL?.trim() || GEMINI_MODEL}) 의미 분석 + 결정적 엔진 교차 검증`,
    };
  } catch {
    return { ...base, analysisNote: "Gemini 호출 실패/시간 초과(8s) — 결정적 하이브리드 엔진으로 자동 전환" };
  }
}

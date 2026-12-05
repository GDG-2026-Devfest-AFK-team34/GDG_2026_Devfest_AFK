import type {
  Agent,
  ChangeProposal,
  Contract,
  SharedDecision,
  Task,
} from "@/types/commonground";

const CATEGORIES: ChangeProposal["category"][] = ["api_contract", "product_policy", "shared_decision"];
const MAX_ITEMS = 200;

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function str(v: unknown, max = 4000): string | undefined {
  return typeof v === "string" ? v.slice(0, max) : undefined;
}

export function asCategory(v: unknown): ChangeProposal["category"] | undefined {
  return CATEGORIES.includes(v as ChangeProposal["category"]) ? (v as ChangeProposal["category"]) : undefined;
}

/** Accepts a client-supplied list only when every kept item has the minimal shape; otherwise uses the fallback. */
function list<T>(v: unknown, keep: (x: Record<string, unknown>) => boolean, fallback: T[]): T[] {
  if (!Array.isArray(v)) return fallback;
  const items = v.slice(0, MAX_ITEMS).filter(isObj).filter(keep);
  return items.length > 0 ? (items as unknown as T[]) : fallback;
}

export function asDecisions(v: unknown, fallback: SharedDecision[]): SharedDecision[] {
  return list<SharedDecision>(v, (d) => typeof d.id === "string" && typeof d.rule === "string", fallback).map((d) => ({
    ...d,
    title: String(d.title ?? d.id),
    version: Number(d.version) || 1,
    rationale: String(d.rationale ?? ""),
    author: String(d.author ?? "User"),
    affectedRoles: strArr(d.affectedRoles) as SharedDecision["affectedRoles"],
    tags: strArr(d.tags),
    updatedAt: String(d.updatedAt ?? new Date().toISOString()),
  }));
}

export function asContracts(v: unknown, fallback: Contract[]): Contract[] {
  return list<Contract>(v, (c) => typeof c.id === "string", fallback).map((c) => ({
    ...c,
    name: String(c.name ?? c.id),
    consumerAgentIds: strArr(c.consumerAgentIds),
    fields: strArr(c.fields),
  }));
}

export function asAgents(v: unknown, fallback: Agent[]): Agent[] {
  return list<Agent>(v, (a) => typeof a.id === "string" && typeof a.role === "string", fallback).map((a) => ({
    ...a,
    name: String(a.name ?? a.id),
    keywords: strArr(a.keywords),
    subscribedPaths: strArr(a.subscribedPaths),
  }));
}

export function asTasks(v: unknown, fallback: Task[]): Task[] {
  return list<Task>(v, (t) => typeof t.id === "string" && typeof t.agentId === "string", fallback).map((t) => ({
    ...t,
    title: String(t.title ?? t.id),
    module: String(t.module ?? ""),
    keywords: strArr(t.keywords),
    dependencies: strArr(t.dependencies),
  }));
}

export { isObj };

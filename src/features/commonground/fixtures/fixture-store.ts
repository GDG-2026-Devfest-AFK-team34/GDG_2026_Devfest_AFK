/**
 * 개발용 fixture 저장소 — 브라우저 localStorage에만 저장한다.
 * 백엔드 DB가 연결되면 사용하지 않는다. 실제 DB 저장으로 표시하지 않는다.
 */
import type { AnalysisDTO, ChangeDTO, ContractView, EventDTO, ProjectSnapshot, RecipientDTO } from "../types";
import { AGENTS, CONTRACTS, TASKS } from "./scenarios";
import { fixtureHash } from "./fixture-analysis";

const KEY = "cg-dev-fixture-v2";

/** 예시 초기 확인 기록: Testing은 게시글 삭제 정책을 아직 확인한 적이 없다 (UNKNOWN) */
const SEED_ACKS: [string, string][] = [
  ["agent-frontend", "intent-post-delete"], ["agent-backend", "intent-post-delete"],
  ["agent-frontend", "contract-user-read"], ["agent-backend", "contract-user-read"], ["agent-testing", "contract-user-read"],
  ["agent-frontend", "contract-order-read"],
];

export interface FixtureProject {
  snapshot: ProjectSnapshot;
  analyses: AnalysisDTO[];
  events: EventDTO[];
  eventSeq: number;
}

type Db = Record<string, FixtureProject>;

function load(): Db {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Db;
  } catch {
    return {};
  }
}

function save(db: Db) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    // 저장 실패는 다음 조회에서 드러난다
  }
}

export const now = () => new Date().toISOString();
export const newId = (prefix: string) =>
  `${prefix}-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(16).slice(2, 10)}`;

export function createProject(): string {
  const db = load();
  const id = newId("demo");
  const t = now();
  const contracts: ContractView[] = CONTRACTS.map((c) => {
    const vid = `${c.id}-v1`;
    return {
      id: c.id, type: c.type, importance: c.importance, key: c.key, name: c.name, activeVersionId: vid, lastActivatedAt: t,
      versions: [{ id: vid, contractId: c.id, version: 1, body: c.body, authorId: "owner", createdAt: t, createdByChangeId: null }],
    };
  });
  db[id] = {
    snapshot: {
      project: { id, name: "예시 프로젝트 · 사용자 서비스", demo: true },
      contracts,
      tasks: TASKS.map((task) => ({ ...task, snippets: task.snippets.map((s) => ({ ...s, sha256: fixtureHash(s.text) })) })),
      agents: AGENTS.map((a) => ({ ...a, demoRole: true, lastExplicitActivityAt: null })),
      changes: [],
      recipients: [],
      acknowledgements: SEED_ACKS.map(([agentId, intentId]) => ({ agentId, intentId, acknowledgedVersion: 1, acknowledgedAt: t, source: "seed" as const })),
      contextRevision: 1,
    },
    analyses: [],
    events: [],
    eventSeq: 0,
  };
  save(db);
  return id;
}

export function getProject(projectId: string): FixtureProject | null {
  return load()[projectId] ?? null;
}

/** 변경을 포함하는 프로젝트 찾기 */
export function findByChange(changeId: string): FixtureProject | null {
  return Object.values(load()).find((p) => p.snapshot.changes.some((c) => c.id === changeId)) ?? null;
}

export function findByRecipient(recipientId: string): FixtureProject | null {
  return Object.values(load()).find((p) => p.snapshot.recipients.some((r) => r.id === recipientId)) ?? null;
}

export function mutate<T>(project: FixtureProject, fn: (p: FixtureProject) => T): T {
  const db = load();
  const current = db[project.snapshot.project.id];
  if (!current) throw new Error("예시 프로젝트를 찾을 수 없습니다. 예시를 다시 시작하세요.");
  const result = fn(current);
  save(db);
  return result;
}

export function addEvent(p: FixtureProject, e: Omit<EventDTO, "seq" | "at">) {
  p.eventSeq += 1;
  p.events.push({ ...e, seq: p.eventSeq, at: now() });
}

export function changeOf(p: FixtureProject, changeId: string): ChangeDTO {
  const c = p.snapshot.changes.find((x) => x.id === changeId);
  if (!c) throw new Error("변경을 찾을 수 없습니다.");
  return c;
}

export function recipientOf(p: FixtureProject, recipientId: string): RecipientDTO {
  const r = p.snapshot.recipients.find((x) => x.id === recipientId);
  if (!r) throw new Error("수신자 항목을 찾을 수 없습니다.");
  return r;
}

export function conflict(message: string, code = "REVISION_CONFLICT"): Error {
  const e = new Error(message);
  e.name = code;
  return e;
}

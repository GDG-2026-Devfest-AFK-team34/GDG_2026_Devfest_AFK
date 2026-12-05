/**
 * Durable AuthAdapter for the Postgres-backed intent services (MCP/auth owner).
 * Implements `AuthAdapter` from `@/domain/api`; see docs/integration.md.
 *
 * - Credentials are opaque random tokens. Only an HMAC-SHA256 digest is stored
 *   (`cg.credentials.token_hash`); the raw token is returned once at creation.
 * - Identity (project, role, agent) comes from the credential row only, never
 *   from a request field, so an agent cannot impersonate another agent or reach
 *   an owner decision.
 * - A presented `Authorization` header is authoritative; it never falls back to
 *   the session cookie.
 */
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { AuthAdapter, ConnectSchema, DemoSessionSchema } from "@/domain/api";
import type { AuthContext } from "@/domain/contracts";
import type { Database, Sql } from "@/server/repositories/postgres";
import { BusinessError, ensure, event, one } from "@/server/services/core";
import { seedDemo } from "@/server/services/demo-seed";
import { intentReads } from "@/server/services/read-model";
import {
  buildSessionCookieHeader,
  extractBearerToken,
  extractSessionCookieToken,
  generateOpaqueToken,
  hashToken,
} from "./context";

const DEMO_TTL_SECONDS = 2 * 60 * 60;
const DEFAULT_SESSION_SECONDS = 24 * 60 * 60;
const MAX_AGENTS_PER_PROJECT = 24;
const MAX_TX_ATTEMPTS = 3;
const SERIALIZATION_FAILURE = "40001";

type CredentialRow = {
  project_id: string;
  actor_id: string;
  agent_id: string | null;
  role: "owner" | "agent";
  demo: boolean;
  seconds_left: number | null;
};
type ActivitySource = "mcp" | "agent_rest" | "browser_simulated";

export interface IssuedAgentCredential {
  projectId: string;
  agentId: string;
  /** Raw token. Shown once; only its digest is stored. */
  token: string;
  expiresAt: string | null;
}
export type IssueAgentCredentialInput = { agentId: string } | { displayName: string; program: string };
export type DurableAuthAdapter = AuthAdapter & {
  issueAgentCredential(ctx: AuthContext, input: IssueAgentCredentialInput): Promise<IssuedAgentCredential>;
};

async function findCredential(q: Sql, token: string): Promise<CredentialRow | undefined> {
  const [row] = await q.rows<CredentialRow>(
    `select c.project_id, c.actor_id, c.agent_id, c.role, p.demo,
            extract(epoch from least(c.expires_at, p.expires_at) - now())::int as seconds_left
       from cg.credentials c join cg.projects p on p.id = c.project_id
      where c.token_hash = $1 and c.revoked_at is null
        and (c.expires_at is null or c.expires_at > now())
        and (p.expires_at is null or p.expires_at > now())`,
    [hashToken(token)],
  );
  return row;
}

function toContext(row: CredentialRow, activitySource: ActivitySource): AuthContext {
  const base = { projectId: row.project_id, actorId: row.actor_id, demo: row.demo };
  if (row.role === "owner") return { ...base, role: "owner", actorKind: "human", agentId: null };
  // Fail closed: an agent credential without an agent must never resolve to the owner.
  ensure(row.role === "agent" && row.agent_id, "UNAUTHENTICATED", "Malformed credential");
  return { ...base, role: "agent", actorKind: "agent", agentId: row.agent_id, activitySource };
}

/** Same policy as `mutate()`: a repeatable-read transaction that loses a race on the project row is retried. */
async function retrySerialization<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if ((error as { code?: string }).code !== SERIALIZATION_FAILURE) throw error;
      if (attempt >= MAX_TX_ATTEMPTS) throw new BusinessError("SERVICE_UNAVAILABLE", "The project is busy; retry the request");
    }
  }
}

const cache = new WeakMap<Database, DurableAuthAdapter>();

export function durableAuth(db: Database): DurableAuthAdapter {
  const existing = cache.get(db);
  if (existing) return existing;
  const adapter: DurableAuthAdapter = {
    async resolve(request) {
      const fromHeader = request.headers.has("authorization");
      const token = fromHeader ? extractBearerToken(request) : extractSessionCookieToken(request);
      ensure(token, "UNAUTHENTICATED", "Missing or malformed credential");
      const row = await db.tx((q) => findCredential(q, token));
      ensure(row, "UNAUTHENTICATED", "Unknown, expired or revoked credential");
      // An agent token held in a browser cookie is a person acting as the agent, not the external agent.
      const source: ActivitySource = !fromHeader ? "browser_simulated"
        : new URL(request.url).pathname.endsWith("/api/mcp") ? "mcp" : "agent_rest";
      return toContext(row, source);
    },

    async startDemo(request, input: z.infer<typeof DemoSessionSchema>) {
      const ctx: AuthContext = {
        projectId: randomUUID(), actorId: randomUUID(), demo: true, role: "owner", actorKind: "human", agentId: null,
      };
      const token = generateOpaqueToken("cg_owner");
      const expiresAt = new Date(Date.now() + DEMO_TTL_SECONDS * 1000).toISOString();
      // Project seed and owner credential commit together: no project without an owner, no orphan credential.
      const seeded = await db.tx(async (q) => {
        const out = await seedDemo(q, ctx, input.scenarioKey, expiresAt);
        await q.rows(
          "insert into cg.credentials(project_id,actor_id,agent_id,role,token_hash,expires_at) values($1,$2,null,'owner',$3,$4)",
          [ctx.projectId, ctx.actorId, hashToken(token), expiresAt],
        );
        return out;
      });
      const context = await intentReads(db).context(ctx);
      return {
        data: { projectId: ctx.projectId, scenarioKey: input.scenarioKey, context, proposal: seeded.proposal },
        cookie: buildSessionCookieHeader(token, { maxAgeSeconds: DEMO_TTL_SECONDS, request }),
      };
    },

    async connect(request, input: z.infer<typeof ConnectSchema>) {
      const row = await db.tx((q) => findCredential(q, input.token));
      ensure(row, "UNAUTHENTICATED", "Unknown, expired or revoked credential");
      return {
        data: { projectId: row.project_id },
        cookie: buildSessionCookieHeader(input.token, {
          maxAgeSeconds: Math.max(1, Math.min(row.seconds_left ?? DEFAULT_SESSION_SECONDS, DEFAULT_SESSION_SECONDS)),
          request,
        }),
      };
    },

    async issueAgentCredential(ctx, input) {
      ensure(ctx.role === "owner", "FORBIDDEN", "Only the project owner can issue agent credentials");
      const token = generateOpaqueToken("cg_agent");
      return retrySerialization(() => db.tx(async (q) => {
        const p = await one<{ expires_at: Date | string | null }>(
          q,
          "select expires_at from cg.projects where id=$1 and (expires_at is null or expires_at>now()) for update",
          [ctx.projectId],
        );
        let agentId: string;
        if ("agentId" in input) {
          agentId = (await one<{ id: string }>(q, "select id from cg.agents where project_id=$1 and id=$2", [ctx.projectId, input.agentId])).id;
        } else {
          const [{ n }] = await q.rows<{ n: number }>("select count(*)::int as n from cg.agents where project_id=$1", [ctx.projectId]);
          ensure(n < MAX_AGENTS_PER_PROJECT, "INVALID_STATE", "Agent limit reached for this project");
          agentId = randomUUID();
          await q.rows("insert into cg.agents(id,project_id,display_name,program) values($1,$2,$3,$4)", [agentId, ctx.projectId, input.displayName, input.program]);
        }
        const expiresAt = p.expires_at ? new Date(p.expires_at).toISOString() : null;
        await q.rows(
          "insert into cg.credentials(project_id,actor_id,agent_id,role,token_hash,expires_at) values($1,$2,$2,'agent',$3,$4)",
          [ctx.projectId, agentId, hashToken(token), expiresAt],
        );
        await event(q, ctx, "agent", agentId, "agent.credential_issued");
        return { projectId: ctx.projectId, agentId, token, expiresAt };
      }));
    },
  };
  cache.set(db, adapter);
  return adapter;
}

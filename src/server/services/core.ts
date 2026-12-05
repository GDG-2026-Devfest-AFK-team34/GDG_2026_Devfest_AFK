import { createHash } from "node:crypto";
import type { ErrorCode } from "@/domain/api";
import type { AuthContext } from "@/domain/contracts";
import type { Database, Sql } from "@/server/repositories/postgres";

export class BusinessError extends Error {
  constructor(public code: ErrorCode, message: string = code, public details?: unknown) { super(message); }
}
export function ensure(ok: unknown, code: ErrorCode, message?: string): asserts ok { if (!ok) throw new BusinessError(code, message); }
export function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value).filter(([,v]) => v !== undefined).sort(([a],[b]) => a < b ? -1 : a === b ? 0 : 1).map(([k,v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
export const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export async function one<T>(q: Sql, text: string, values: unknown[] = []): Promise<T> { const [row] = await q.rows<T>(text, values); ensure(row, "NOT_FOUND"); return row; }
export type ProjectRow = { id: string; name: string; demo: boolean; context_revision: number };
export const project = (q: Sql, ctx: AuthContext, lock = false) => one<ProjectRow>(q, `select * from cg.projects where id=$1 and (expires_at is null or expires_at>now())${lock ? " for update" : ""}`, [ctx.projectId]);
export async function event(q: Sql, ctx: AuthContext, type: string, id: string, name: string, payload: unknown = {}) {
  await q.rows(`with seq as (update cg.projects set last_event_seq=last_event_seq+1 where id=$1 returning last_event_seq) insert into cg.audit_events(project_id,event_seq,actor_id,entity_type,entity_id,event_type,payload) select $1,last_event_seq,$2,$3,$4,$5,$6 from seq`, [ctx.projectId,ctx.actorId,type,id,name,canonical(payload)]);
}
export async function mutate<T>(db: Database, ctx: AuthContext, op: string, key: string, input: unknown, fn:(q: Sql,p: ProjectRow)=>Promise<T>): Promise<T> {
  for (let retry=0;;retry++) {
    try { return await db.tx(async q => {
      const p = await project(q,ctx,true);
      const args = [ctx.projectId,ctx.actorId,op,key];
      const requestHash = hash(canonical(input));
      const [old] = await q.rows<{ request_hash: string; result: T }>("select request_hash,result from cg.mutation_keys where project_id=$1 and actor_id=$2 and operation=$3 and key=$4",args);
      if (old) { ensure(old.request_hash===requestHash,"IDEMPOTENCY_MISMATCH"); return old.result; }
      const result = await fn(q,p);
      await q.rows("insert into cg.mutation_keys(project_id,actor_id,operation,key,request_hash,result) values($1,$2,$3,$4,$5,$6)",[...args,requestHash,canonical(result)]);
      return result;
    }); } catch(error) { if (retry>=3 || (error as {code?: string}).code !== "40001") throw error; }
  }
}

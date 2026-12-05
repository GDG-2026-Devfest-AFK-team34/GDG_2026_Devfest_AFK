import { randomUUID } from "node:crypto";
import { demoFixtures } from "@/domain/demo";
import type { DemoFixture, DemoScenarioKey } from "@/domain/demo";
import type { AuthContext } from "@/domain/contracts";
import type { Sql } from "@/server/repositories/postgres";
import { canonical, hash } from "./core";

export async function seedDemo(q: Sql, ctx: AuthContext, scenario: DemoScenarioKey, expiresAt: string) {
  const f: DemoFixture = demoFixtures[scenario];
  await q.rows("insert into cg.projects(id,name,demo,expires_at) values($1,$2,true,$3)",[ctx.projectId,f.name,expiresAt]);
  const ids = new Map<string,{id:string;version:string}>();
  for(const doc of [f.active,...f.otherContracts]) {
    const id=randomUUID(), version=randomUUID(), text=typeof doc==="string", key=text ? "posts.delete" : doc.contractKey, type=text ? "REQUIREMENT" : "API_CONTRACT";
    ids.set(key,{id,version});
    await q.rows("insert into cg.contracts(id,project_id,key,title,type,active_version_id) values($1,$2,$3,$4,$5,$6)",[id,ctx.projectId,key,text ? "Post deletion policy" : doc.description,type,version]);
    await q.rows("insert into cg.contract_versions(id,project_id,contract_id,type,version_no,body,body_hash,author_id) values($1,$2,$3,$4,1,$5,$6,$7)",[version,ctx.projectId,id,type,canonical(doc),hash(canonical(doc)),ctx.actorId]);
  }
  const agents:Record<string,string>={};
  for(const task of f.tasks) {
    const agent=randomUUID(); agents[task.label]=agent;
    const refs=task.reference ? [{contractId:ids.get(task.reference.key)!.id,role:task.reference.role,selectors:task.reference.selectors}] : [];
    const source=task.source ?? (task.description ? {path:"registered-task.md",text:task.description} : null);
    const snippets=source ? [{id:"fixture-v1",...source,sha256:hash(source.text),capturedAt:new Date().toISOString()}] : [];
    await q.rows("insert into cg.agents(id,project_id,display_name,program) values($1,$2,$3,'demo-fixture')",[agent,ctx.projectId,task.label]);
    await q.rows("insert into cg.tasks(project_id,owner_agent_id,title,description,references_declared,contract_refs,snippets) values($1,$2,$3,$4,$5,$6,$7)",[ctx.projectId,agent,task.title,task.description,!!task.reference,canonical(refs),canonical(snippets)]);
  }
  const base=ids.get(typeof f.active==="string" ? "posts.delete" : f.active.contractKey)!;
  return { agents, proposal:{contractId:base.id,baseVersionId:base.version,proposedBody:f.proposed,reason:f.reason} };
}

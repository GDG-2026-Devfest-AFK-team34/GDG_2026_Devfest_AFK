import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { CreateIntentSchema, PatchTaskSchema, RegisterAgentSchema, TaskSchema } from "@/domain/api";
import type { AuthContext } from "@/domain/contracts";
import type { Database, Sql } from "@/server/repositories/postgres";
import { canonical, ensure, event, hash, mutate, one } from "./core";

type Row=Record<string,unknown>&{id:string};
type Task=z.infer<typeof TaskSchema>;
function sources(input:Task["snippets"]) {
  return input.map(x=>{const text=x.text.replace(/\r\n?/g,"\n");return {...x,text,sha256:hash(text),capturedAt:new Date().toISOString()};});
}
async function validateTask(q:Sql,c:AuthContext,owner:string,refs:Task["contractRefs"]) {
  await one(q,"select id from cg.agents where project_id=$1 and id=$2",[c.projectId,owner]);
  for(const id of new Set(refs.map(r=>r.contractId))) await one(q,"select id from cg.contracts where project_id=$1 and id=$2",[c.projectId,id]);
}
const bump=(q:Sql,c:AuthContext)=>q.rows("update cg.projects set context_revision=context_revision+1 where id=$1",[c.projectId]);
export function projectWrites(db:Database) {return {
  async createIntent(c:AuthContext,input:z.input<typeof CreateIntentSchema>,key:string) {
    const v=CreateIntentSchema.parse(input); ensure(c.role==="owner","FORBIDDEN");
    return mutate(db,c,"intent.create",key,v,async q=>{
      ensure(!(await q.rows("select id from cg.contracts where project_id=$1 and key=$2",[c.projectId,v.key])).length,"INVALID_INPUT","Intent key already exists");
      const id=randomUUID(),version=randomUUID(),body=canonical(v.content);
      await q.rows("insert into cg.contracts(id,project_id,key,title,type,active_version_id) values($1,$2,$3,$4,$5,$6)",[id,c.projectId,v.key,v.title,v.type,version]);
      await q.rows("insert into cg.contract_versions(id,project_id,contract_id,type,version_no,body,body_hash,author_id) values($1,$2,$3,$4,1,$5,$6,$7)",[version,c.projectId,id,v.type,body,hash(body),c.actorId]);
      await bump(q,c);await event(q,c,"intent",id,"intent.created");return {id};
    });
  },
  async registerAgent(c:AuthContext,input:z.input<typeof RegisterAgentSchema>,key:string) {
    const v=RegisterAgentSchema.parse(input); ensure(c.role==="agent","FORBIDDEN");
    return mutate(db,c,"agent.register",key,v,async q=>{const row=await one<Row>(q,"update cg.agents set display_name=$3,program=$4,last_seen_at=now() where project_id=$1 and id=$2 returning id,display_name,program,last_seen_at",[c.projectId,c.agentId,v.displayName,v.program]);await event(q,c,"agent",row.id,"agent.registered");return row;});
  },
  async createTask(c:AuthContext,input:z.input<typeof TaskSchema>,key:string) {
    const v=TaskSchema.parse(input),owner=c.agentId??v.ownerAgentId; ensure(owner,"INVALID_INPUT","ownerAgentId is required for owner-created tasks");ensure(!c.agentId||!v.ownerAgentId||v.ownerAgentId===c.agentId,"FORBIDDEN");
    return mutate(db,c,"task.create",key,v,async q=>{
      await validateTask(q,c,owner,v.contractRefs);
      const row=await one<Row>(q,"insert into cg.tasks(project_id,owner_agent_id,title,description,references_declared,contract_refs,snippets) values($1,$2,$3,$4,$5,$6,$7) returning *",[c.projectId,owner,v.title,v.description,v.referencesDeclared,canonical(v.contractRefs),canonical(sources(v.snippets))]);
      await bump(q,c);await event(q,c,"task",row.id,"task.created");return row;
    });
  },
  async editTask(c:AuthContext,id:string,input:z.input<typeof PatchTaskSchema>,key:string) {
    const v=PatchTaskSchema.parse(input);
    return mutate(db,c,"task.edit",key,{id,v},async q=>{
      const t=await one<{owner_agent_id:string;revision:number;contract_refs:Task["contractRefs"]}>(q,"select * from cg.tasks where project_id=$1 and id=$2",[c.projectId,id]);
      ensure(c.role==="owner"||c.agentId===t.owner_agent_id&&(!v.ownerAgentId||v.ownerAgentId===c.agentId),"FORBIDDEN");ensure(t.revision===v.expectedRevision,"REVISION_CONFLICT");
      await validateTask(q,c,v.ownerAgentId??t.owner_agent_id,v.contractRefs??t.contract_refs);
      const row=await one<Row>(q,"update cg.tasks set owner_agent_id=coalesce($2,owner_agent_id),title=coalesce($3,title),description=coalesce($4,description),references_declared=coalesce($5,references_declared),contract_refs=coalesce($6,contract_refs),snippets=coalesce($7,snippets),revision=revision+1 where id=$1 returning *",[id,v.ownerAgentId??null,v.title??null,v.description??null,v.referencesDeclared??null,v.contractRefs?canonical(v.contractRefs):null,v.snippets?canonical(sources(v.snippets)):null]);
      await bump(q,c);await event(q,c,"task",id,"task.edited");return row;
    });
  },
};}

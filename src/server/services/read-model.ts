import type { ContractDTO, ContractVersionDTO, RecipientDTO, AnalysisDTO, ChangeDTO, ContextDTO, AgentDTO } from "@/domain/api";
import type { AuthContext, TaskSnapshot, IntentContent, IntentType } from "@/domain/contracts";
import type { Database, Sql } from "@/server/repositories/postgres";
import { drift } from "./intents";
import { one,project } from "./core";

type Row=Record<string,unknown>;
export function dto<T>(row:Row, overrides:Row={}) { return Object.assign(Object.fromEntries(Object.entries(row).map(([k,v])=>[k.replace(/_([a-z])/g,(_,x:string)=>x.toUpperCase()),v instanceof Date?v.toISOString():v])),overrides) as T; }
export const changeDto=(row:Row,type:IntentType)=>dto<ChangeDTO>(row,{intentType:type,proposedBy:row.proposer_id});
export const recipientDto=(row:Row)=>dto<RecipientDTO>(row,{request:row.request_snapshot,targetContractVersionId:row.target_version_id,alignmentStatus:null});
export function analysisDto(row:Row,revision:number):AnalysisDTO { const s=row.snapshot as {proposalRevision:number;projectContextRevision:number;baseVersionId:string}; const {snapshot,...publicRow}=row; void snapshot; return dto<AnalysisDTO>(publicRow,{changeRevision:revision,proposalRevision:s.proposalRevision,projectContextRevision:s.projectContextRevision,baseVersionId:s.baseVersionId}); }
async function registry(q:Sql,c:AuthContext,id?:string) {
  const rows=await q.rows<Row&{id:string;active_version_id:string;candidate_id:string|null}>(`select i.*,ch.approved_version_id candidate_id from cg.contracts i left join cg.changes ch on ch.contract_id=i.id and ch.status='approved' where i.project_id=$1 and ($2::uuid is null or i.id=$2) order by i.key`,[c.projectId,id??null]);
  return Promise.all(rows.map(async i=>{
    const versions=(await q.rows<Row>("select * from cg.contract_versions where project_id=$1 and contract_id=$2 order by version_no desc",[c.projectId,i.id])).map(r=>dto<ContractVersionDTO>(r));
    return dto<ContractDTO>(i,{versions,active:versions.find(v=>v.id===i.active_version_id),candidate:versions.find(v=>v.id===i.candidate_id)??null});
  }));
}
export function intentReads(db:Database) { return {
  context(c:AuthContext) { return db.tx(async(q):Promise<ContextDTO>=>{
    const p=await project(q,c); const contracts=await registry(q,c);
    const tasks=(await q.rows<Row>("select * from cg.tasks where project_id=$1 order by id",[c.projectId])).map(r=>dto<TaskSnapshot>(r));
    const agents=(await q.rows<Row>("select id,display_name,program,last_seen_at from cg.agents where project_id=$1 order by id",[c.projectId])).map(r=>dto<AgentDTO>(r));
    return {projectId:p.id,name:p.name,demo:p.demo,contextRevision:p.context_revision,contracts,tasks,agents,drift:await drift(q,c)};
  }); },
  contract(c:AuthContext,id:string) { return db.tx(async q=>{await project(q,c); await one(q,"select id from cg.contracts where project_id=$1 and id=$2",[c.projectId,id]); return (await registry(q,c,id))[0];}); },
  change(c:AuthContext,id:string) { return db.tx(async q=>{
    const p=await project(q,c);
    const ch=await one<Row&{type:IntentType; revision:number; active_version_id:string;status:string;approved_context_revision:number|null;proposal_revision:number;base_version_id:string;previous_body:IntentContent}>(q,`select ch.*,i.type,i.active_version_id,v.body previous_body from cg.changes ch join cg.contracts i on i.id=ch.contract_id join cg.contract_versions v on v.id=ch.base_version_id where ch.project_id=$1 and ch.id=$2`,[c.projectId,id]);
    const [a]=await q.rows<Row>("select * from cg.analyses where project_id=$1 and change_id=$2 order by started_at desc,id desc limit 1",[c.projectId,id]);
    const rs=(await q.rows<Row>("select r.*,v.version_no target_version from cg.change_recipients r join cg.contract_versions v on v.id=r.target_version_id where r.project_id=$1 and r.change_id=$2 and ($3::uuid is null or r.agent_id=$3) order by r.id",[c.projectId,id,c.agentId])).map(recipientDto);
    const analysis=a?analysisDto(a,ch.revision):null;
    if(analysis && ["draft","analyzed"].includes(ch.status) && (analysis.proposalRevision!==ch.proposal_revision||analysis.projectContextRevision!==p.context_revision||ch.base_version_id!==ch.active_version_id||analysis.state==="running"&&Date.now()-Date.parse(analysis.startedAt)>90000)) analysis.state="stale";
    const activationBlockers:{code: "ACTIVE_VERSION_CHANGED"|"CONTEXT_CHANGED"|"RECIPIENTS_NOT_CONFIRMED"|"INVALID_STATE";recipientId?:string}[]=[];
    if(ch.status!=="approved") activationBlockers.push({code:"INVALID_STATE"});
    else { if(ch.base_version_id!==ch.active_version_id) activationBlockers.push({code:"ACTIVE_VERSION_CHANGED"}); if(ch.approved_context_revision!==p.context_revision) activationBlockers.push({code:"CONTEXT_CHANGED"}); for(const r of rs) if(r.status==="blocked"||r.required&&(r.status!=="confirmed"||r.reportHash!==r.confirmedReportHash)) activationBlockers.push({code:"RECIPIENTS_NOT_CONFIRMED",recipientId:r.id}); }
    return {change:changeDto(ch,ch.type),previousContent:ch.previous_body,analysis,recipients:rs,activeVersionId:ch.active_version_id,activationBlockers};
  }); },
  events(c:AuthContext,after:string,limit:number) {return db.tx(async q=>{
    await project(q,c);
    const rows=await q.rows<Row&{event_seq:string}>("select * from cg.audit_events where project_id=$1 and event_seq>$2::bigint order by event_seq limit $3",[c.projectId,after,limit+1]);
    const events=rows.slice(0,limit);
    return {events:events.map(r=>dto(r,{eventSeq:String(r.event_seq)})),nextCursor:String(events.at(-1)?.event_seq??after),hasMore:rows.length>limit};
  });},
}; }

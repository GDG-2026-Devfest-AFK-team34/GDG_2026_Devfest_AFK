import type { z } from "zod";
import { ApproveChangeSchema, ProposeChangeSchema, RespondSchema, type IntentDriftDTO, type ReportInput } from "@/domain/api";
import { ImpactFindingSchema, type AnalysisResult, type AnalysisSnapshot, type AuthContext, type ImpactAnalyzer, type IntentContent, type IntentType, type TaskSnapshot } from "@/domain/contracts";
import type { Database, Sql } from "@/server/repositories/postgres";
import { BusinessError, canonical, ensure, event, hash, mutate, one, project } from "./core";

type Intent = { id:string; key:string; type:IntentType; active_version_id:string; body:IntentContent };
type Change = { id:string; contract_id:string; base_version_id:string; proposer_id:string; proposer_agent_id:string|null; proposed_body:IntentContent; reason:string; revision:number; proposal_revision:number; status:string; approved_version_id:string|null; approved_context_revision:number|null };
type Recipient = { id:string; agent_id:string; change_id:string; contract_id:string; target_version_id:string; revision:number; status:string; task_ids:string[]; report_hash:string|null; confirmed_report_hash:string|null; required:boolean; handshake:{responseStatus:string}|null };
const intent = (q:Sql,c:AuthContext,id:string) => one<Intent>(q,"select i.*,v.body from cg.contracts i join cg.contract_versions v on v.id=i.active_version_id where i.project_id=$1 and i.id=$2",[c.projectId,id]);
const change = (q:Sql,c:AuthContext,id:string) => one<Change>(q,"select * from cg.changes where project_id=$1 and id=$2",[c.projectId,id]);
const recipient = (q:Sql,c:AuthContext,id:string) => one<Recipient>(q,"select * from cg.change_recipients where project_id=$1 and id=$2",[c.projectId,id]);
const owner = (c:AuthContext) => ensure(c.role==="owner","FORBIDDEN");
const author = (c:AuthContext,ch:Change) => ensure(c.role==="owner" || c.agentId===ch.proposer_agent_id,"FORBIDDEN");
const expectRevision = (n:number,expected:number) => ensure(n===expected,"REVISION_CONFLICT");
function validBody(i:Intent,b:IntentContent) { ensure(i.type==="REQUIREMENT" ? typeof b==="string" : typeof b!=="string" && b.contractKey===i.key,"UNSUPPORTED_CONTRACT"); }
const open = (ch:Change) => ensure(ch.status==="draft"|| ch.status==="analyzed","INVALID_STATE");
const tasks = (q:Sql,c:AuthContext) => q.rows<TaskSnapshot>(`select id,owner_agent_id as "ownerAgentId",title,description,revision,references_declared as "referencesDeclared",contract_refs as "contractRefs",snippets from cg.tasks where project_id=$1 order by id limit 13`,[c.projectId]);
const taskEvidence = (t:TaskSnapshot) => t.description.trim() ? [...t.snippets,{id:"@task-description",path:"registered-task.md",text:t.description,sha256:hash(t.description),capturedAt:"1970-01-01T00:00:00.000Z"}] : t.snippets;
function verify(s:AnalysisSnapshot,r:AnalysisResult) {
  ensure(typeof r.summary==="string" && r.summary.trim() && Array.isArray(r.findings) && Array.isArray(r.structuralChanges),"AI_OUTPUT_INVALID");
  const remaining=new Map(s.registeredTasks.map(t=>[t.id,t]));
  for(const raw of r.findings){
    const parsed=ImpactFindingSchema.safeParse(raw); ensure(parsed.success,"AI_OUTPUT_INVALID");
    const f=parsed.data,t=remaining.get(f.taskId); ensure(t,"AI_OUTPUT_INVALID"); remaining.delete(f.taskId);
    if(!t.referencesDeclared&&!t.snippets.length) ensure(f.verdict==="unknown","AI_OUTPUT_INVALID");
    if(s.intentType==="REQUIREMENT" && ["affected","possible"].includes(f.verdict)) ensure(f.evidence.length,"AI_OUTPUT_INVALID");
    for(const e of f.evidence) {
      const src=t.snippets.find(x=>x.id===e.sourceId); ensure(src && hash(src.text)===src.sha256 && src.sha256===e.sourceHash,"AI_OUTPUT_INVALID");
      const lines=src.text.split("\n"); ensure(e.lineEnd<=lines.length && lines.slice(e.lineStart-1,e.lineEnd).join("\n").includes(e.quote),"AI_OUTPUT_INVALID");
    }
  }
  ensure(!remaining.size,"AI_OUTPUT_INVALID");
  return {...r,coverage:{registeredTaskCount:s.registeredTasks.length,analyzedTaskCount:r.findings.length,missingInputTaskIds:s.registeredTasks.filter(t=>!t.referencesDeclared&&!t.snippets.length).map(t=>t.id),repositoryScanned:false as const}};
}
export function intentServices(db:Database,analyzeImpact?:ImpactAnalyzer) {
  return {
    propose(c:AuthContext,input:z.input<typeof ProposeChangeSchema>,key:string) {
      const v=ProposeChangeSchema.parse(input);
      return mutate(db,c,"propose",key,v,async q=>{
        const i=await intent(q,c,v.contractId); validBody(i,v.proposedBody); ensure(i.active_version_id===v.baseVersionId,"ACTIVE_VERSION_CHANGED");
        const ch=await one<Change>(q,"insert into cg.changes(project_id,contract_id,base_version_id,proposer_id,proposer_agent_id,proposed_body,reason,title) values($1,$2,$3,$4,$5,$6,$7,$8) returning *",[c.projectId,i.id,v.baseVersionId,c.actorId,c.agentId,canonical(v.proposedBody),v.reason,v.title??null]);
        await event(q,c,"change",ch.id,"change.proposed"); return ch;
      });
    },
    edit(c:AuthContext,id:string,v:{expectedRevision:number;proposedBody:IntentContent;reason:string},key:string) { return mutate(db,c,"edit",key,{id,v},async q=>{
      const ch=await change(q,c,id); author(c,ch); open(ch); expectRevision(ch.revision,v.expectedRevision); validBody(await intent(q,c,ch.contract_id),v.proposedBody);
      const row=await one<Change>(q,"update cg.changes set proposed_body=$2,reason=$3,proposal_revision=proposal_revision+1,revision=revision+1,status='draft' where id=$1 returning *",[id,canonical(v.proposedBody),v.reason]);
      await event(q,c,"change",id,"change.edited"); return row;
    }); },
    async analyze(c:AuthContext,id:string,expectedRevision:number,key:string) {
      const run=await mutate(db,c,"analysis.start",key,{id,expectedRevision},async(q,p)=>{
        const ch=await change(q,c,id); author(c,ch); open(ch); expectRevision(ch.revision,expectedRevision);
        const i=await intent(q,c,ch.contract_id); ensure(i.active_version_id===ch.base_version_id,"ACTIVE_VERSION_CHANGED");
        await q.rows("update cg.analyses set state='stale',finished_at=now() where change_id=$1 and state='running' and started_at < now()-interval '90 seconds'",[id]);
        ensure(!(await q.rows("select id from cg.analyses where change_id=$1 and state='running'",[id])).length,"REQUEST_IN_PROGRESS");
        const ts=(await tasks(q,c)).map(t=>({...t,snippets:i.type==="REQUIREMENT" ? taskEvidence(t) : t.snippets}));
        const common={changeId:id,contractId:i.id,proposalRevision:ch.proposal_revision,projectContextRevision:p.context_revision,baseVersionId:ch.base_version_id,proposedBodyHash:hash(canonical(ch.proposed_body)),taskRevisions:ts.map(t=>({taskId:t.id,revision:t.revision})),analyzedTaskIds:ts.map(t=>t.id),repositoryScanned:false as const,reason:ch.reason,registeredTasks:ts};
        const s={...common,intentType:i.type,baseContract:i.body,proposedContract:ch.proposed_body} as AnalysisSnapshot;
        const encoded=canonical(s); ensure(ts.length<=12&&encoded.length<=30000,"INPUT_TOO_LARGE");
        const a=await one<{id:string}>(q,"insert into cg.analyses(project_id,change_id,state,snapshot,input_hash) values($1,$2,'running',$3,$4) returning id",[c.projectId,id,encoded,hash(encoded)]);
        await event(q,c,"analysis",a.id,"analysis.started"); return {id:a.id,s};
      });
      // Claim execution exactly once, even when an idempotent start is replayed.
      const claim=await db.tx(q=>q.rows("update cg.analyses set model='__running__' where id=$1 and state='running' and model is null returning id",[run.id]));
      if(!claim.length) {
        const old=await db.tx(q=>one<{id:string;state:string;error_code?:BusinessError["code"]}>(q,"select * from cg.analyses where project_id=$1 and id=$2",[c.projectId,run.id]));
        ensure(old.state==="succeeded",old.state==="running" ? "REQUEST_IN_PROGRESS" : old.error_code??"STALE_ANALYSIS"); return old;
      }
      let result:AnalysisResult|null=null,model:string|null=null,code:BusinessError["code"]|null=null;
      const signal=AbortSignal.timeout(30000);
      try {
        ensure(analyzeImpact,"AI_UNAVAILABLE","No impact analyzer is connected");
        const output=await Promise.race([analyzeImpact(run.s,signal),new Promise<never>((_,reject)=>signal.addEventListener("abort",()=>reject(new BusinessError("AI_TIMEOUT")),{once:true}))]);
        result=verify(run.s,output.result); model=output.model;
      } catch(e) { code=e instanceof BusinessError ? e.code : signal.aborted?"AI_TIMEOUT":"AI_UNAVAILABLE"; }
      const saved=await mutate(db,c,"analysis.finish",key,{id:run.id},async(q,p)=>{
        const ch=await change(q,c,id); const i=await intent(q,c,ch.contract_id);
        const expired=await one<{state:string}>(q,"select state from cg.analyses where id=$1",[run.id]);
        const stale=expired.state!=="running" || !["draft","analyzed"].includes(ch.status) || ch.proposal_revision!==run.s.proposalRevision || p.context_revision!==run.s.projectContextRevision || i.active_version_id!==run.s.baseVersionId;
        const state=stale?"stale":result?"succeeded":"failed";
        if(state==="succeeded") await q.rows("update cg.changes set status='analyzed',revision=revision+1 where id=$1",[id]);
        const row=await one<{id:string;state:string;error_code:BusinessError["code"]|null}>(q,"update cg.analyses set state=$2,result=$3,model=$4,error_code=$5,finished_at=now() where id=$1 returning *",[run.id,state,canonical(result),model,stale?"STALE_ANALYSIS":code]);
        await event(q,c,"analysis",run.id,`analysis.${state}`); return row;
      });
      ensure(saved.state==="succeeded",saved.error_code??"AI_UNAVAILABLE"); return saved;
    },
    async approve(c:AuthContext,id:string,input:z.input<typeof ApproveChangeSchema>,key:string) {
      owner(c); const v=ApproveChangeSchema.parse(input);
      return mutate(db,c,"approve",key,{id,v},async(q,p)=>{
        const ch=await change(q,c,id); expectRevision(ch.revision,v.expectedRevision); ensure(ch.status==="analyzed","INVALID_STATE");
        const i=await intent(q,c,ch.contract_id); ensure(i.active_version_id===ch.base_version_id,"ACTIVE_VERSION_CHANGED");
        const a=await one<{id:string;state:string;snapshot:AnalysisSnapshot;result:AnalysisResult}>(q,"select id,state,snapshot,result from cg.analyses where project_id=$1 and change_id=$2 order by started_at desc,id desc limit 1",[c.projectId,id]);
        ensure(a.id===v.analysisId&&a.state==="succeeded"&&a.snapshot.proposalRevision===ch.proposal_revision&&a.snapshot.projectContextRevision===p.context_revision&&a.snapshot.baseVersionId===i.active_version_id,"STALE_ANALYSIS");
        ensure(!(await q.rows("select id from cg.changes where project_id=$1 and contract_id=$2 and status='approved'",[c.projectId,i.id])).length,"APPROVED_CHANGE_EXISTS");
        const ids=new Map(a.snapshot.registeredTasks.map(t=>[t.id,t.ownerAgentId])); const seen=new Set<string>(); const agents=new Set<string>();
        for(const r of v.recipientPlan){ ensure(!agents.has(r.agentId),"INVALID_INPUT"); agents.add(r.agentId); for(const t of r.taskIds){ ensure(ids.get(t)===r.agentId&&!seen.has(t),"INVALID_INPUT"); seen.add(t); } }
        for(const x of v.excludedFindings){ensure(ids.has(x.taskId)&&!seen.has(x.taskId),"INVALID_INPUT"); seen.add(x.taskId);}
        ensure(a.result.findings.every(f=>f.verdict==="no_evidence"||seen.has(f.taskId)),"INVALID_INPUT","An impact finding is not covered");
        const ver=await one<{id:string}>(q,"insert into cg.contract_versions(project_id,contract_id,type,version_no,parent_version_id,body,body_hash,author_id) select $1,$2,$3,coalesce(max(version_no),0)+1,$4,$5,$6,$7 from cg.contract_versions where contract_id=$2 returning *",[c.projectId,i.id,i.type,ch.base_version_id,canonical(ch.proposed_body),hash(canonical(ch.proposed_body)),ch.proposer_id]);
        const updated=await one<Change>(q,"update cg.changes set status='approved',revision=revision+1,approved_version_id=$2,approved_analysis_id=$3,approved_context_revision=$4,approved_at=now() where id=$1 returning *",[id,ver.id,a.id,p.context_revision]);
        const recipients=[];
        for(const r of v.recipientPlan) recipients.push(await one<Recipient>(q,"insert into cg.change_recipients(project_id,change_id,contract_id,target_version_id,agent_id,required,task_ids,request_snapshot) values($1,$2,$3,$4,$5,$6,$7,$8) returning *",[c.projectId,id,i.id,ver.id,r.agentId,r.required,r.taskIds,r.request]));
        await event(q,c,"change",id,"change.approved",{candidateId:ver.id,recipientCount:recipients.length,excludedFindings:v.excludedFindings}); return {change:updated,activeVersionId:i.active_version_id,candidate:ver,recipients};
      });
    },
    inbox(c:AuthContext,limit=50) { ensure(c.role==="agent","FORBIDDEN"); return db.tx(async q=> { await project(q,c); return q.rows<Record<string,unknown>>(`select r.*,ch.status as change_status,ch.reason,v.body as proposed_body,i.type as intent_type from cg.change_recipients r join cg.changes ch on ch.id=r.change_id join cg.contract_versions v on v.id=r.target_version_id join cg.contracts i on i.id=r.contract_id where r.project_id=$1 and r.agent_id=$2 order by r.created_at desc,r.id limit $3`,[c.projectId,c.agentId,limit]); }); },
    async respond(c:AuthContext,id:string,input:z.input<typeof RespondSchema>,key:string) {
      ensure(c.role==="agent","FORBIDDEN"); const v=RespondSchema.parse(input);
      return mutate(db,c,"respond",key,{id,v},async q=>{
        const r=await recipient(q,c,id); ensure(r.agent_id===c.agentId,"FORBIDDEN"); expectRevision(r.revision,v.expectedRevision);
        ensure((await change(q,c,r.change_id)).status==="approved","INVALID_STATE");
        let status:string;
        if(v.action==="acknowledge") {
          ensure(["pending","acknowledged","blocked","in_progress"].includes(r.status),"INVALID_STATE");
          ensure(v.targetVersionId===r.target_version_id,"INVALID_INPUT");
          ensure(new Set(v.handshake.affectedTasks).size===v.handshake.affectedTasks.length&&v.handshake.affectedTasks.every(t=>r.task_ids.includes(t)),"INVALID_INPUT");
          if(v.handshake.responseStatus==="ACCEPTED") ensure(v.handshake.plannedChanges.length&&v.handshake.affectedTasks.length===r.task_ids.length,"INVALID_INPUT");
          else ensure(v.handshake.concerns.length,"INVALID_INPUT");
          status=v.handshake.responseStatus==="ACCEPTED" ? "acknowledged" : "blocked";
          await acknowledge(q,c,r.contract_id,r.target_version_id);
        } else {
          const allowed={start:["acknowledged"],block:["acknowledged","in_progress"],resume:["blocked"]};
          ensure(allowed[v.action].includes(r.status)&&r.handshake?.responseStatus==="ACCEPTED","INVALID_STATE"); status=v.action==="block"?"blocked":"in_progress";
        }
        const row=await one<Recipient>(q,"update cg.change_recipients set status=$2,revision=revision+1, handshake=coalesce($3,handshake), handshake_at=case when $3 is not null then now() else handshake_at end, acknowledged_at=case when $3 is not null then coalesce(acknowledged_at,now()) else acknowledged_at end, activity_source=case when $3 is not null then $4 else activity_source end where id=$1 returning *",[id,status,v.action==="acknowledge"?canonical(v.handshake):null,c.activitySource??"agent_rest"]);
        await event(q,c,"recipient",id,v.action==="acknowledge"?"recipient.handshake":"recipient.responded",{status,...(v.action==="block"?{reason:v.reason}:{})}); return row;
      });
    },
    async resolveHandshake(c:AuthContext,id:string,v:{expectedRevision:number;note:string},key:string) {
      owner(c);
      return mutate(db,c,"handshake.resolve",key,{id,v},async q=>{
        const r=await recipient(q,c,id);
        ensure((await change(q,c,r.change_id)).status==="approved"&&r.status==="blocked"&&r.handshake?.responseStatus!=="ACCEPTED"&&r.handshake,"INVALID_STATE");
        expectRevision(r.revision,v.expectedRevision);
        const row=await one<Recipient>(q,"update cg.change_recipients set revision=revision+1,handshake_resolution=jsonb_build_object('note',$2::text,'resolvedAt',now(),'resolvedBy',$3::uuid) where id=$1 returning *",[id,v.note,c.actorId]);
        await event(q,c,"recipient",id,"recipient.handshake_answered",{note:v.note}); return row;
      });
    },
    acknowledgeActive(c:AuthContext,id:string,versionId:string,key:string) {
      ensure(c.role==="agent","FORBIDDEN"); return mutate(db,c,"acknowledgeActive",key,{id,versionId},async q=>{
        const i=await intent(q,c,id); ensure(i.active_version_id===versionId,"ACTIVE_VERSION_CHANGED");
        ensure((await q.rows(`select 1 from cg.tasks t where t.project_id=$1 and t.owner_agent_id=$2 and t.contract_refs @> $3::jsonb union all select 1 from cg.change_recipients where project_id=$1 and agent_id=$2 and contract_id=$4 limit 1`,[c.projectId,c.agentId,canonical([{contractId:id}]),id])).length,"NOT_FOUND");
        const row=await acknowledge(q,c,id,versionId); if(row) await event(q,c,"intent",id,"intent.acknowledged",{versionId}); return {intentId:id,versionId};
      });
    },
    report(c:AuthContext,id:string,v:ReportInput,key:string) {
      ensure(c.role==="agent","FORBIDDEN"); return mutate(db,c,"report",key,{id,v},async q=>{
        const r=await recipient(q,c,id); ensure(r.agent_id===c.agentId,"FORBIDDEN"); const ch=await change(q,c,r.change_id);
        ensure(ch.status==="approved"&&(r.status==="in_progress"||["confirmed","reported"].includes(r.status)||r.status==="acknowledged"&&v.resolution==="not_applicable"),"INVALID_STATE"); expectRevision(r.revision,v.expectedRevision);
        ensure(v.targetContractVersionId===r.target_version_id,"INVALID_INPUT");
        ensure(v.resolution==="not_applicable" ? v.testOutputExcerpt||v.commitRef||v.limitations.length : v.commitRef||v.testOutputExcerpt||v.changedPaths.length,"INVALID_INPUT","Report evidence is required");
        const report=Object.fromEntries(Object.entries(v).filter(([k])=>k!=="expectedRevision")); const digest=hash(canonical(report));
        const row=await one<Recipient>(q,"update cg.change_recipients set status='reported',revision=revision+1,report=$2,report_hash=$3,confirmed_report_hash=null,confirmed_by=null,confirmed_at=null,reported_at=now() where id=$1 returning *",[id,canonical(report),digest]);
        await event(q,c,"recipient",id,"recipient.reported",{reportHash:digest}); return row;
      });
    },
    review(c:AuthContext,id:string,v:{expectedRevision:number;reportHash:string;note?:string},key:string,confirm:boolean) {
      owner(c); return mutate(db,c,confirm?"confirm":"request-changes",key,{id,v},async q=>{
        const r=await recipient(q,c,id); ensure((await change(q,c,r.change_id)).status==="approved"&&r.status==="reported","INVALID_STATE"); expectRevision(r.revision,v.expectedRevision); ensure(r.report_hash===v.reportHash,"REVISION_CONFLICT");
        const row=await one<Recipient>(q,"update cg.change_recipients set revision=revision+1,status=$2,confirmed_report_hash=$3,confirmed_by=$4,review_note=$5,confirmed_at=case when $4::uuid is null then null else now() end where id=$1 returning *",[id,confirm?"confirmed":"in_progress",confirm?v.reportHash:null,confirm?c.actorId:null,v.note??null]);
        await event(q,c,"recipient",id,confirm?"recipient.confirmed":"recipient.changes_requested",{reportHash:v.reportHash,note:v.note}); return row;
      });
    },
    async decide(c:AuthContext,id:string,v:{expectedRevision:number;reason:string},key:string,decision:"rejected"|"cancelled") {
      owner(c);
      return mutate(db,c,decision,key,{id,v},async q=>{
        const ch=await change(q,c,id); expectRevision(ch.revision,v.expectedRevision);
        ensure((decision==="rejected"?["analyzed"]:["draft","analyzed","approved"]).includes(ch.status),"INVALID_STATE");
        const row=await one<Change>(q,"update cg.changes set status=$2,revision=revision+1,decision_reason=$3 where id=$1 returning *",[id,decision,v.reason]);
        await event(q,c,"change",id,`change.${decision}`,{reason:v.reason}); return row;
      });
    },
    activate(c:AuthContext,id:string,expectedRevision:number,key:string) {
      owner(c); return mutate(db,c,"activate",key,{id,expectedRevision},async(q,p)=>{
        const ch=await change(q,c,id); expectRevision(ch.revision,expectedRevision); ensure(ch.status==="approved","INVALID_STATE");
        const i=await intent(q,c,ch.contract_id); ensure(i.active_version_id===ch.base_version_id,"ACTIVE_VERSION_CHANGED"); ensure(ch.approved_context_revision===p.context_revision,"CONTEXT_CHANGED");
        const rs=await q.rows<Recipient>("select * from cg.change_recipients where project_id=$1 and change_id=$2 order by id",[c.projectId,id]);
        ensure(rs.every(r=>r.status!=="blocked"&&(!r.required||r.status==="confirmed"&&r.report_hash&&r.report_hash===r.confirmed_report_hash)),"RECIPIENTS_NOT_CONFIRMED");
        await q.rows("update cg.contracts set active_version_id=$2,revision=revision+1 where id=$1",[i.id,ch.approved_version_id]);
        await q.rows("update cg.projects set context_revision=context_revision+1 where id=$1",[c.projectId]);
        const row=await one<Change>(q,"update cg.changes set revision=revision+1,status='activated',activated_at=now() where id=$1 returning *",[id]);
        await event(q,c,"change",id,"change.activated"); return row;
      });
    },
    drift(c:AuthContext) { return db.tx(async q=>{await project(q,c); return drift(q,c);}); },
  };
}
async function acknowledge(q:Sql,c:AuthContext,id:string,version:string){
  return (await q.rows("insert into cg.intent_acknowledgements(project_id,agent_id,intent_id,version_id) values($1,$2,$3,$4) on conflict do nothing returning version_id",[c.projectId,c.agentId,id,version]))[0];
}
export function drift(q:Sql,c:AuthContext) {
  return q.rows<IntentDriftDTO>(`with relevant as (
    select t.owner_agent_id agent_id, (ref->>'contractId')::uuid intent_id from cg.tasks t cross join lateral jsonb_array_elements(t.contract_refs) ref where t.project_id=$1
    union select agent_id,contract_id from cg.change_recipients where project_id=$1
  ) select r.agent_id as "agentId",i.id as "intentId", v.id as "latestVersionId",v.version_no as "latestVersion", a.id as "acknowledgedVersionId", a.version_no as "acknowledgedVersion", a.acknowledged_at as "acknowledgedAt", case when a.id is null then 'UNKNOWN' when a.id=v.id then 'SYNCED' else 'STALE' end status
  from relevant r join cg.contracts i on i.project_id=$1 and i.id=r.intent_id
  left join cg.changes ch on ch.project_id=$1 and ch.contract_id=i.id and ch.status='approved'
  join cg.contract_versions v on v.id=coalesce(ch.approved_version_id,i.active_version_id)
  left join lateral (select av.id,av.version_no,ack.acknowledged_at from cg.intent_acknowledgements ack join cg.contract_versions av on av.id=ack.version_id where ack.project_id=$1 and ack.intent_id=i.id and ack.agent_id=r.agent_id and av.id in (select approved_version_id from cg.changes where contract_id=i.id and status in ('approved','activated') union select i.active_version_id union select av0.parent_version_id from cg.contract_versions av0 where av0.contract_id=i.id and av0.id=i.active_version_id) order by av.version_no desc limit 1) a on true
  where ($2::uuid is null or r.agent_id=$2) order by i.key,r.agent_id`,[c.projectId,c.agentId]);
}

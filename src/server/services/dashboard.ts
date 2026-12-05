import type { AuthContext, IntentContent } from "@/domain/contracts";
import type { AnalysisDTO, ChangeDetailDTO, ChangeDTO, RecipientDTO } from "@/domain/api";
import type { Database } from "@/server/repositories/postgres";
import { project, one } from "./core";
import { changeDto, dto, intentReads, recipientDto } from "./read-model";
import type { IntentType } from "@/domain/contracts";

export const dashboardBody = (body:IntentContent,key:string) => typeof body==="string" ? {kind:"requirement" as const,contractKey:key,statement:body} : body;
export function dashboardRecipient(r:RecipientDTO) {
  const {targetVersion, activitySource, handshakeResolution} = r as RecipientDTO & {targetVersion?:number;activitySource?:string;handshakeResolution?:unknown};
  return {...r,acknowledgedVersion:r.acknowledgedAt?targetVersion??null:null,blockedReason:r.status==="blocked"?r.handshake?.concerns.join(" · ")||null:null,
    latestReport:r.report?{...r.report,reportHash:r.reportHash,submittedAt:r.reportedAt,simulated:activitySource==="browser_simulated"}:null,
    handshake:r.handshake?{...r.handshake,id:r.id,recipientId:r.id,changeId:r.changeId,agentId:r.agentId,targetVersion,submittedAt:r.handshakeAt,source:activitySource,alignment:null,humanResolution:handshakeResolution??null}:null};
}
const display=(x:unknown)=>x===undefined?null:typeof x==="string"?x:JSON.stringify(x);
export function dashboardAnalysis(a:AnalysisDTO|null){return a&&{...a,engine:a.model??"",summary:a.result?.summary??"",findings:a.result?.findings??[],diff:a.result?.structuralChanges.map(x=>({path:x.path,before:display(x.before),after:display(x.after),kind:x.kind==="modified"?"changed":x.kind}))??[],coverage:a.result?.coverage??{registeredTaskCount:0,analyzedTaskCount:0,missingInputTaskIds:[],repositoryScanned:false},error:a.errorCode?{code:a.errorCode,message:a.errorCode}:null};}
export function dashboardChange(ch:ChangeDTO,key:string,title:string,latestAnalysisId:string|null){return {...ch,title:(ch as ChangeDTO&{title?:string}).title??title,proposedBody:dashboardBody(ch.proposedBody,key),latestAnalysisId};}
export function dashboard(db:Database){
  const reads=intentReads(db);
  return {
    async snapshot(c:AuthContext){
      const ctx=await reads.context(c);
      return db.tx(async q=>{
        await project(q,c);
        const cs=await q.rows<Record<string,unknown>&{type:IntentType;key:string;intent_title:string;latest_analysis_id:string|null}>(`select ch.*,i.type,i.key,i.title intent_title,(select id from cg.analyses a where a.change_id=ch.id order by started_at desc,id desc limit 1) latest_analysis_id from cg.changes ch join cg.contracts i on i.id=ch.contract_id where ch.project_id=$1 order by ch.created_at desc,ch.id`,[c.projectId]);
        const rs=await q.rows<Record<string,unknown>>(`select r.*,v.version_no target_version from cg.change_recipients r join cg.contract_versions v on v.id=r.target_version_id where r.project_id=$1 and ($2::uuid is null or r.agent_id=$2) order by r.id`,[c.projectId,c.agentId]);
        const acks=await q.rows<Record<string,unknown>>(`select a.agent_id,a.intent_id,a.version_id,v.version_no acknowledged_version,a.acknowledged_at,r.activity_source source from cg.intent_acknowledgements a join cg.contract_versions v on v.id=a.version_id left join cg.change_recipients r on r.target_version_id=a.version_id and r.agent_id=a.agent_id where a.project_id=$1 and ($2::uuid is null or a.agent_id=$2)`,[c.projectId,c.agentId]);
        return {...ctx,project:{id:ctx.projectId,name:ctx.name,demo:ctx.demo,approvalPolicy:"manual"},
          contracts:ctx.contracts.map(i=>({...i,name:i.title,lastActivatedAt:cs.find(ch=>ch.approved_version_id===i.activeVersionId)?.activated_at??i.active.createdAt,versions:i.versions.map(v=>({...v,body:dashboardBody(v.body,i.key),version:v.versionNo,createdByChangeId:cs.find(c=>c.approved_version_id===v.id)?.id??null}))})),
          agents:ctx.agents.map(a=>({...a,scope:a.program,demoRole:a.program==="demo-fixture",lastExplicitActivityAt:a.lastSeenAt})),changes:cs.map(ch=>dashboardChange(changeDto(ch,ch.type),ch.key,ch.intent_title,ch.latest_analysis_id)),recipients:rs.map(r=>dashboardRecipient(recipientDto(r))),acknowledgements:acks.map(a=>dto(a))};
      });
    },
    async detail(c:AuthContext,id:string,d?:ChangeDetailDTO){
      const detail=d??await reads.change(c,id), i=await reads.contract(c,detail.change.contractId);
      const events=await db.tx(q=>q.rows<{event_seq:string;created_at:Date;actor_id:string;event_type:string;entity_id:string;payload:unknown}>(`select e.* from cg.audit_events e where project_id=$1 and (entity_id=$2 or entity_id in (select id from cg.change_recipients where project_id=$1 and change_id=$2 and ($3::uuid is null or agent_id=$3)) or entity_id in (select id from cg.analyses where project_id=$1 and change_id=$2)) order by event_seq`,[c.projectId,id,c.agentId]));
      return {...detail,change:dashboardChange(detail.change,i.key,i.title,detail.analysis?.id??null),analysis:dashboardAnalysis(detail.analysis),recipients:detail.recipients.map(dashboardRecipient),events:events.map(e=>({seq:Number(e.event_seq),at:e.created_at,actor:e.actor_id,action:e.event_type,target:e.entity_id,result:JSON.stringify(e.payload),simulated:(e.payload as {source?:string})?.source==="browser_simulated"}))};
    },
    async recipient(c:AuthContext,id:string){const r=await db.tx(q=>one<Record<string,unknown>>(q,"select r.*,v.version_no target_version from cg.change_recipients r join cg.contract_versions v on v.id=r.target_version_id where r.project_id=$1 and r.id=$2 and ($3::uuid is null or r.agent_id=$3)",[c.projectId,id,c.agentId]));return dashboardRecipient(recipientDto(r));}
  };
}

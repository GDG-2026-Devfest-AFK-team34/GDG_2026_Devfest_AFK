import { z } from "zod";
import * as api from "@/domain/api";
import { uuid } from "@/domain/contracts";
import { backend } from "@/server/services/integration";
import { BusinessError, ensure } from "@/server/services/core";
import { changeDto, dto, recipientDto } from "@/server/services/read-model";

import { dashboard, dashboardChange } from "@/server/services/dashboard";

async function payload(request:Request) {
  const reader=request.body?.getReader(); if(!reader) return {};
  const text=new TextDecoder(); let body="",size=0;
  try { while(true) { const {done,value}=await reader.read(); if(done) break; size+=value.length; if(size>96000){ await reader.cancel(); throw new BusinessError("INPUT_TOO_LARGE"); } body+=text.decode(value,{stream:true}); } }
  finally { reader.releaseLock(); }
  body+=text.decode(); try{return JSON.parse(body) as unknown;} catch {throw new BusinessError("INVALID_INPUT","Expected JSON request body");}
}
async function route(request:Request, path:string[], createBackend=backend) {
  const requestId=crypto.randomUUID(), headers=new Headers({"Cache-Control":"no-store"});
  const ok=(data:unknown)=>Response.json({data,meta:{requestId}},{headers});
  try {
    const [resource,id,action]=path;
    ensure(path.length<=4 && (path.length!==4 || resource==="recipients"&&action==="handshake"&&path[3]==="resolve"),"NOT_FOUND");
    const method=request.method, write=method!=="GET", query=new URL(request.url).searchParams;
    const key=write?api.IdempotencyKeySchema.parse(request.headers.get("Idempotency-Key")):"";
    const body=write?await payload(request):null;
    const {auth,reads,writes,projectWrites,db}=createBackend();
    const web=dashboard(db);
    ensure(auth,"SERVICE_UNAVAILABLE","Authentication adapter is not connected");
    if(method==="POST"&&(resource==="demo"&&id==="session"||resource==="session"&&id==="connect")&&!action){
      const out=resource==="demo" ? await auth.startDemo(request,api.DemoSessionSchema.parse(body),key) : await auth.connect(request,api.ConnectSchema.parse(body),key);
      headers.append("Set-Cookie",out.cookie); return ok(out.data);
    }
    const c=await auth.resolve(request);
    if(write && (request.headers.has("cookie")||c.role==="owner")){ const origin=process.env.APP_ORIGIN??new URL(request.url).origin; ensure(request.headers.get("Origin")===origin,"FORBIDDEN","Invalid request origin"); }
    const idValue=()=>uuid.parse(id);
    if(method==="GET"){
      if(resource==="projects"&&action==="context"){ensure(idValue()===c.projectId,"NOT_FOUND"); return ok(await web.snapshot(c));}
      if(resource==="contracts"&&id&&!action) return ok(await reads.contract(c,idValue()));
      if(resource==="changes"&&id&&!action) return ok(await web.detail(c,idValue()));
      if(resource==="changes"&&id&&action==="activation-readiness") {ensure(c.role==="owner","FORBIDDEN"); const d=await reads.change(c,idValue()); return ok({ready:!d.activationBlockers.length,blockers:d.activationBlockers.map(b=>b.recipientId?`${b.code}: ${b.recipientId}`:b.code)});}
      if(resource==="inbox"&&!id) {const rs=await writes.inbox(c,api.LimitSchema.parse(query.get("limit")??undefined));return ok({projectId:c.projectId,agentId:c.agentId,items:rs.map(r=>({...recipientDto(r),changeStatus:r.change_status,reason:r.reason,proposedBody:r.proposed_body,intentType:r.intent_type}))});}
      if(resource==="events"&&!id) return ok(await reads.events(c,api.CursorSchema.parse(query.get("afterCursor")??undefined),api.LimitSchema.parse(query.get("limit")??undefined)));
    }
    if(resource==="changes") {
      let parsed:api.ProposeChangeInput;
      if(method==="POST"&&!id){ parsed=api.ProposeChangeSchema.parse(await unwrapRequirement(body,c,reads)); const row=await writes.propose(c,parsed,key); const i=await reads.contract(c,row.contract_id);return ok(dashboardChange(changeDto(row,i.type),i.key,i.title,null)); }
      const changeId=idValue();
      if(method==="PATCH"&&!action){ await writes.edit(c,changeId,api.EditChangeSchema.parse(await unwrapRequirement(body,c,reads,changeId)),key); return ok((await web.detail(c,changeId)).change); }
      if(method==="POST"&&action==="analyze"){await writes.analyze(c,changeId,api.RevisionInputSchema.parse(body).expectedRevision,key);return ok(await web.detail(c,changeId));}
      if(method==="POST"&&action==="approve"){const out=await writes.approve(c,changeId,api.ApproveChangeSchema.parse(body),key);return ok({...await web.detail(c,changeId),candidate:dto(out.candidate)});}
      if(method==="POST"&&action==="activate"){await writes.activate(c,changeId,api.RevisionInputSchema.parse(body).expectedRevision,key);return ok(await web.detail(c,changeId));}
      if(method==="POST"&&(action==="reject"||action==="cancel")){await writes.decide(c,changeId,api.DecisionSchema.parse(body),key,action==="reject"?"rejected":"cancelled");return ok(await web.detail(c,changeId));}
    }
    if(method==="POST"&&resource==="intents"&&action==="acknowledge") return ok(await writes.acknowledgeActive(c,idValue(),api.AcknowledgeIntentSchema.parse(body).versionId,key));
    if(method==="POST"&&resource==="intents"&&!id){const out=await projectWrites.createIntent(c,api.CreateIntentSchema.parse(body),key);return ok(await reads.contract(c,out.id));}
    if(method==="POST"&&resource==="agents"&&id==="register"&&!action) return ok(dto(await projectWrites.registerAgent(c,api.RegisterAgentSchema.parse(body),key)));
    if(resource==="tasks"&&method==="POST"&&!id) return ok(dto(await projectWrites.createTask(c,api.TaskSchema.parse(body),key)));
    if(resource==="tasks"&&method==="PATCH"&&id&&!action) return ok(dto(await projectWrites.editTask(c,idValue(),api.PatchTaskSchema.parse(body),key)));
    if(method==="PATCH"&&resource==="projects"&&action==="settings"){ensure(idValue()===c.projectId,"NOT_FOUND");ensure(c.role==="owner","FORBIDDEN");const v=z.strictObject({approvalPolicy:z.enum(["auto","manual"])}).parse(body);ensure(v.approvalPolicy==="manual","INVALID_STATE","Automatic approval, confirmation and activation are not enabled");return ok({approvalPolicy:"manual"});}
    if(method==="POST"&&resource==="recipients"){
      const rid=idValue();
      if(action==="respond") return ok(recipientDto(await writes.respond(c,rid,api.RespondSchema.parse(body),key)));
      if(action==="report") return ok(recipientDto(await writes.report(c,rid,api.ReportSchema.parse(body),key)));
      if(action==="confirm") {await writes.review(c,rid,api.ConfirmSchema.parse(body),key,true);return ok(await web.recipient(c,rid));}
      if(action==="request-changes"){ensure(c.role==="owner","FORBIDDEN");const v=api.RequestChangesSchema.partial({reportHash:true}).parse(body);const reportHash=v.reportHash??(await web.recipient(c,rid)).reportHash;ensure(reportHash,"INVALID_STATE");await writes.review(c,rid,{...v,reportHash,note:v.reason},key,false);return ok(await web.recipient(c,rid));}
      if(action==="handshake"&&path[3]==="resolve"){await writes.resolveHandshake(c,rid,api.ResolveHandshakeSchema.parse(body),key);return ok(await web.recipient(c,rid));}
    }
    throw new BusinessError("NOT_FOUND");
  } catch(e) {
    const error=e instanceof BusinessError ? e : e instanceof z.ZodError ? new BusinessError("INVALID_INPUT","Request did not match the API schema",e.issues) : new BusinessError("INTERNAL_ERROR");
    return Response.json({error:{code:error.code,message:error.message,retryable:api.httpStatus[error.code]>=500||error.code==="REQUEST_IN_PROGRESS",details:error.details},meta:{requestId}},{status:api.httpStatus[error.code],headers});
  }
}
const handle=async(request:Request,context:{params:Promise<{path:string[]}>})=>route(request,(await context.params).path);
export {handle as GET,handle as POST,handle as PATCH};
async function unwrapRequirement(body:unknown,c:Awaited<ReturnType<api.AuthAdapter["resolve"]>>,reads:ReturnType<typeof backend>["reads"],changeId?:string) {
  if(!body||typeof body!=="object"||!("proposedBody" in body)) return body;
  const b=body.proposedBody;
  if(!b||typeof b!=="object"||!("kind" in b)||b.kind!=="requirement") return body;
  const v=z.strictObject({kind:z.literal("requirement"),contractKey:z.string(),statement:z.string(),terms:z.array(z.string().max(120)).max(30).optional()}).parse(b);
  const id=changeId?(await reads.change(c,changeId)).change.contractId:uuid.parse((body as {contractId?:unknown}).contractId);
  const i=await reads.contract(c,id); ensure(i.type==="REQUIREMENT"&&i.key===v.contractKey,"UNSUPPORTED_CONTRACT");
  return {...body,proposedBody:v.statement};
}

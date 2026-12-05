import { z } from "zod";
import * as api from "@/domain/api";
import { uuid } from "@/domain/contracts";
import { backend } from "@/server/services/integration";
import { BusinessError, ensure } from "@/server/services/core";
import { analysisDto, changeDto, dto, recipientDto } from "@/server/services/read-model";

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
    ensure(path.length<=3,"NOT_FOUND");
    const method=request.method, write=method!=="GET", query=new URL(request.url).searchParams;
    const key=write?api.IdempotencyKeySchema.parse(request.headers.get("Idempotency-Key")):"";
    const body=write?await payload(request):null;
    const {auth,reads,writes,projectWrites}=createBackend();
    ensure(auth,"SERVICE_UNAVAILABLE","Authentication adapter is not connected");
    if(method==="POST"&&(resource==="demo"&&id==="session"||resource==="session"&&id==="connect")&&!action){
      const out=resource==="demo" ? await auth.startDemo(request,api.DemoSessionSchema.parse(body),key) : await auth.connect(request,api.ConnectSchema.parse(body),key);
      headers.append("Set-Cookie",out.cookie); return ok(out.data);
    }
    const c=await auth.resolve(request);
    if(write && (request.headers.has("cookie")||c.role==="owner")){ const origin=process.env.APP_ORIGIN??new URL(request.url).origin; ensure(request.headers.get("Origin")===origin,"FORBIDDEN","Invalid request origin"); }
    const idValue=()=>uuid.parse(id);
    if(method==="GET"){
      if(resource==="projects"&&action==="context"){ensure(idValue()===c.projectId,"NOT_FOUND"); return ok(await reads.context(c));}
      if(resource==="contracts"&&id&&!action) return ok(await reads.contract(c,idValue()));
      if(resource==="changes"&&id&&!action) return ok(await reads.change(c,idValue()));
      if(resource==="inbox"&&!id) {const rs=await writes.inbox(c,api.LimitSchema.parse(query.get("limit")??undefined));return ok({projectId:c.projectId,agentId:c.agentId,items:rs.map(r=>({...recipientDto(r),changeStatus:r.change_status,reason:r.reason,proposedBody:r.proposed_body,intentType:r.intent_type}))});}
      if(resource==="events"&&!id) return ok(await reads.events(c,api.CursorSchema.parse(query.get("afterCursor")??undefined),api.LimitSchema.parse(query.get("limit")??undefined)));
    }
    if(resource==="changes") {
      let parsed:api.ProposeChangeInput;
      if(method==="POST"&&!id){ const v=api.ProposeChangeSchema.safeParse(body); ensure(v.success,"INVALID_INPUT"); parsed=v.data; const row=await writes.propose(c,parsed,key); return ok(changeDto(row,(await reads.contract(c,row.contract_id)).type)); }
      const changeId=idValue();
      if(method==="PATCH"&&!action){ await writes.edit(c,changeId,api.EditChangeSchema.parse(body),key); return ok((await reads.change(c,changeId)).change); }
      if(method==="POST"&&action==="analyze"){const row=await writes.analyze(c,changeId,api.RevisionInputSchema.parse(body).expectedRevision,key);return ok(analysisDto(row,(await reads.change(c,changeId)).change.revision));}
      if(method==="POST"&&action==="approve"){const out=await writes.approve(c,changeId,api.ApproveChangeSchema.parse(body),key);return ok({...out,change:changeDto(out.change,(await reads.contract(c,out.change.contract_id)).type),candidate:dto(out.candidate),recipients:out.recipients.map(recipientDto)});}
      if(method==="POST"&&action==="activate"){await writes.activate(c,changeId,api.RevisionInputSchema.parse(body).expectedRevision,key);return ok((await reads.change(c,changeId)).change);}
      if(method==="POST"&&(action==="reject"||action==="cancel")){await writes.decide(c,changeId,api.DecisionSchema.parse(body),key,action==="reject"?"rejected":"cancelled");return ok((await reads.change(c,changeId)).change);}
    }
    if(method==="POST"&&resource==="intents"&&action==="acknowledge") return ok(await writes.acknowledgeActive(c,idValue(),api.AcknowledgeIntentSchema.parse(body).versionId,key));
    if(method==="POST"&&resource==="intents"&&!id){const out=await projectWrites.createIntent(c,api.CreateIntentSchema.parse(body),key);return ok(await reads.contract(c,out.id));}
    if(method==="POST"&&resource==="agents"&&id==="register"&&!action) return ok(dto(await projectWrites.registerAgent(c,api.RegisterAgentSchema.parse(body),key)));
    if(resource==="tasks"&&method==="POST"&&!id) return ok(dto(await projectWrites.createTask(c,api.TaskSchema.parse(body),key)));
    if(resource==="tasks"&&method==="PATCH"&&id&&!action) return ok(dto(await projectWrites.editTask(c,idValue(),api.PatchTaskSchema.parse(body),key)));
    if(method==="POST"&&resource==="recipients"){
      const rid=idValue();
      if(action==="respond") return ok(recipientDto(await writes.respond(c,rid,api.RespondSchema.parse(body),key)));
      if(action==="report") return ok(recipientDto(await writes.report(c,rid,api.ReportSchema.parse(body),key)));
      if(action==="confirm") return ok(recipientDto(await writes.review(c,rid,api.ConfirmSchema.parse(body),key,true)));
      if(action==="request-changes"){const v=api.RequestChangesSchema.parse(body);return ok(recipientDto(await writes.review(c,rid,{...v,note:v.reason},key,false)));}
    }
    throw new BusinessError("NOT_FOUND");
  } catch(e) {
    const error=e instanceof BusinessError ? e : e instanceof z.ZodError ? new BusinessError("INVALID_INPUT","Request did not match the API schema",e.issues) : new BusinessError("INTERNAL_ERROR");
    return Response.json({error:{code:error.code,message:error.message,retryable:api.httpStatus[error.code]>=500||error.code==="REQUEST_IN_PROGRESS",details:error.details},meta:{requestId}},{status:api.httpStatus[error.code],headers});
  }
}
const handle=async(request:Request,context:{params:Promise<{path:string[]}>})=>route(request,(await context.params).path);
export {handle as GET,handle as POST,handle as PATCH};

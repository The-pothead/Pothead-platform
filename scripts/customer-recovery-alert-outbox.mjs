// Durable single-host reference outbox. No notification provider, scheduling, or payment access.
// The trusted runner must supply an exclusive persistent directory and an idempotent transport.
import {open,rename,unlink,mkdir} from "node:fs/promises";
import {join,isAbsolute} from "node:path";
import {randomUUID} from "node:crypto";
import {isRecoveryAlertKey,recoveryAlertDecision} from "./customer-recovery-alert-policy.mjs";
const MAX=4096;
const empty=()=>({version:1,delivered:null,pending:null});
const validTime=v=>Number.isSafeInteger(v)&&v>=0;
const keys=(v,n)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===n;
const validDelivered=v=>v===null||(keys(v,2)&&isRecoveryAlertKey(v.key)&&validTime(v.deliveredAt));
const validPending=v=>v===null||(keys(v,4)&&typeof v.id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v.id)&&["incident","reminder","recovered"].includes(v.type)&&isRecoveryAlertKey(v.key)&&(v.type==="recovered")===(v.key==="normal:")&&validTime(v.createdAt));
function validate(s){if(!keys(s,3)||s.version!==1||!validDelivered(s.delivered)||!validPending(s.pending))throw Error("PH_ALERT_STATE_INVALID");return s;}
async function load(path){
 let f;try{f=await open(path,"r");}catch(e){if(e.code==="ENOENT")return empty();throw Error("PH_ALERT_STATE_UNAVAILABLE");}
 try{const b=Buffer.alloc(MAX+1);const {bytesRead}=await f.read(b,0,b.length,0);if(bytesRead>MAX)throw Error("PH_ALERT_STATE_INVALID");return validate(JSON.parse(b.subarray(0,bytesRead).toString("utf8")));}catch{throw Error("PH_ALERT_STATE_INVALID");}finally{await f.close();}
}
async function persist(dir,path,s){
 const temp=join(dir,"state-"+randomUUID()+".tmp");const f=await open(temp,"wx",0o600);
 try{await f.writeFile(JSON.stringify(validate(s)));await f.sync();}finally{await f.close();}
 try{await rename(temp,path);const d=await open(dir,"r");try{await d.sync();}finally{await d.close();}}finally{await unlink(temp).catch(()=>{});}
}
export async function runRecoveryAlertOutbox({directory,result,deliver,clock=Date.now}){
 if(typeof directory!=="string"||!isAbsolute(directory)||typeof deliver!=="function")throw Error("PH_ALERT_CONFIG_INVALID");
 await mkdir(directory,{recursive:true,mode:0o700});
 const lockPath=join(directory,"runner.lock"),statePath=join(directory,"state.json");
 let lock;try{lock=await open(lockPath,"wx",0o600);}catch(e){if(e.code==="EEXIST")return {status:"busy"};throw Error("PH_ALERT_STATE_UNAVAILABLE");}
 try{
  let s=await load(statePath);
  const now=clock();if(!validTime(now)||s.delivered?.deliveredAt>now||s.pending?.createdAt>now)throw Error("PH_ALERT_CLOCK_INVALID");
  if(!s.pending){
   const decision=recoveryAlertDecision(result,s.delivered,now);
   if(!decision.event)return {status:"idle"};
   s={...s,pending:{id:randomUUID(),...decision.event,createdAt:now}};
   await persist(directory,statePath,s); // Persist event ID BEFORE attempting transport.
  }
  const event=s.pending;
  let ack;try{ack=await deliver(Object.freeze({...event}));}catch{return {status:"pending"};}
  if(!ack||ack.accepted!==true||ack.id!==event.id)return {status:"pending"};
  const deliveredAt=clock();if(!validTime(deliveredAt)||deliveredAt<now)throw Error("PH_ALERT_CLOCK_INVALID");
  s={version:1,delivered:{key:event.key,deliveredAt},pending:null};
  await persist(directory,statePath,s);
  return {status:"delivered",type:event.type};
 }finally{await lock.close();await unlink(lockPath);}
}

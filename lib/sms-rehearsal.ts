// PH-041C: SMS rehearsal only; no provider or destination.
import type {NotificationQuote} from "./transactional-notification.ts";
import {renderSmsRehearsal,SMS_TEMPLATE_VERSION} from "./sms-template.ts";
type Job={intentId:string;lease:string;quote:NotificationQuote};
export type RehearsalStore={schedule:()=>Promise<number>;claim:()=>Promise<Job|null>;finish:(job:Job,result:{decision:"rendered"|"suppressed";version:number;digest:string|null})=>Promise<{state:string}>;fail:(job:Job)=>Promise<{state:string}>};
export async function runSmsRehearsal(store:RehearsalStore,now:()=>number=Date.now){
 const scheduled=await store.schedule(),job=await store.claim();
 if(!job)return {scheduled,processed:0,state:"idle"};
 try{
  const message=renderSmsRehearsal(job.quote,now());
  const digest=message?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(message))))).map(b=>b.toString(16).padStart(2,"0")).join(""):null;
  const r=await store.finish(job,{decision:message?"rendered":"suppressed",version:SMS_TEMPLATE_VERSION,digest});
  if(!["rendered","suppressed","stale"].includes(r.state))throw Error("PH_SMS_REHEARSAL_RESULT");
  return {scheduled,processed:1,state:r.state};
 }catch{
  let state="uncertain";try{state=(await store.fail(job)).state;}catch{/* lease expiry recovers */}return {scheduled,processed:1,state};
 }
}
export function smsRehearsalStore(key:string,send:typeof fetch=fetch):RehearsalStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_SMS_REHEARSAL_DISABLED");
 async function rpc(action:string,payload:unknown){
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_sms_rehearsal_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_SMS_REHEARSAL_DB_UNAVAILABLE");
  return r.json();
 }
 return {schedule:()=>rpc("schedule",{}),claim:()=>rpc("claim",{}),finish:(j,r)=>rpc("finish",{intent:j.intentId,lease:j.lease,...r}),fail:j=>rpc("fail",{intent:j.intentId,lease:j.lease})};
}

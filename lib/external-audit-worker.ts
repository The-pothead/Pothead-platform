// PH-034C: service-only, bounded scheduler integration. No money mutations.
import {auditExternalCommerce,type AuditQuote,type AuditResult} from "./external-commerce-audit.ts";
import type {StripeTestConfig} from "./stripe-test.ts";
type Job={holdId:string;lease:string;quote:AuditQuote};
export type ExternalAuditStore={claim:()=>Promise<Job|null>;finish:(job:Job,result:AuditResult)=>Promise<{decision:string}>};
export async function runExternalAudit(c:StripeTestConfig,store:ExternalAuditStore,send:typeof fetch=fetch){
 const job=await store.claim();
 if(!job)return {processed:0,decision:"idle"};
 // On an uncertain outcome, the durable lease expires and the next tick retries.
 const facts=await auditExternalCommerce(c,job.quote,send);
 const r=await store.finish(job,facts);
 if(!["matched","review","stale"].includes(r.decision))throw Error("PH_EXTERNAL_AUDIT_INVALID_RESULT");
 return {processed:1,decision:r.decision};
}
export function externalAuditStore(key:string,send:typeof fetch=fetch):ExternalAuditStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_COMMERCE_DISABLED");
 async function rpc(action:string,payload:unknown){
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_external_audit_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_EXTERNAL_AUDIT_DB_UNAVAILABLE");return r.json();
 }
 return {claim:()=>rpc("claim",{}),finish:(j,result)=>rpc("finish",{hold:j.holdId,lease:j.lease,result})};
}

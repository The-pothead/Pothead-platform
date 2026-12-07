import {sandboxEmail,submitSandboxEmail,type SandboxEmail} from "./resend-sandbox.ts";
const payload=()=>sandboxEmail("Potatoes may be available again","The Pothead: Availability may have returned for your selected drop. Check current availability before ordering. No reservation or priority is guaranteed.");
type Job={intentId:string;lease:string;quote:{testRecipient:unknown;entryId:unknown}};
type Finish={state:"accepted"|"retry"|"review";code:string;providerId:string|null};
export type WaitlistSendStore={schedule:()=>Promise<number>;claim:()=>Promise<Job|null>;authorize:(j:Job,p:SandboxEmail)=>Promise<{payload:SandboxEmail;firstSubmitAt:string}|null>;finish:(j:Job,r:Finish)=>Promise<{state:string}>};
export async function runWaitlistTestSend(key:string,store:WaitlistSendStore,send:typeof fetch=fetch,now:()=>number=Date.now){
 if(!/^re_[A-Za-z0-9_-]{10,200}$/.test(key))throw Error("PH_RESEND_TEST_NOT_CONFIGURED");
 const scheduled=await store.schedule(),j=await store.claim();
 if(!j)return {scheduled,processed:0,state:"idle"};
 if(j.quote.testRecipient!=="delivered@resend.dev"||j.quote.entryId!==j.intentId){const r=await store.finish(j,{state:"review",code:"invalid_payload",providerId:null});return {scheduled,processed:1,state:r.state};}
 const p=payload(),permit=await store.authorize(j,p);
 if(!permit)return {scheduled,processed:1,state:"deferred"};
 if(permit.payload.from!==p.from||permit.payload.subject!==p.subject||permit.payload.text!==p.text||JSON.stringify(permit.payload.to)!==JSON.stringify(p.to)){const r=await store.finish(j,{state:"review",code:"invalid_payload",providerId:null});return {scheduled,processed:1,state:r.state};}
 const result=await submitSandboxEmail(key,j.intentId,permit.payload,Date.parse(permit.firstSubmitAt),now(),send);
 const r=await store.finish(j,result.state==="accepted"?{state:"accepted",code:"accepted",providerId:result.providerId}:{state:result.state,code:result.code,providerId:null});
 return {scheduled,processed:1,state:r.state};
}
export function waitlistTestSendStore(key:string,send:typeof fetch=fetch):WaitlistSendStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_WAITLIST_TEST_SEND_DISABLED");
 async function rpc(action:string,payload:unknown){
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_waitlist_test_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_WAITLIST_TEST_DB_UNAVAILABLE");return r.json();
 }
 return {schedule:()=>rpc("schedule",{}),claim:()=>rpc("claim",{}),authorize:(j,p)=>rpc("authorize",{intent:j.intentId,lease:j.lease,payload:p}),finish:(j,r)=>rpc("finish",{intent:j.intentId,lease:j.lease,...r})};
}

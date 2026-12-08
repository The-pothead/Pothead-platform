import {renderNotification,type NotificationQuote} from "./transactional-notification.ts";
import {sandboxEmail,submitSandboxEmail,isSimulatorRecipient,type SandboxEmail,type ResendOutcome} from "./resend-sandbox.ts";
type Job={intentId:string;lease:string;quote:NotificationQuote&{testRecipient:unknown};payload:SandboxEmail|null;firstSubmitAt:string|null};
type Permit={payload:SandboxEmail;firstSubmitAt:string};
type Finish={state:"accepted"|"retry"|"review";code:string;providerId:string|null};
export type NotificationSendStore={schedule:()=>Promise<number>;claim:()=>Promise<Job|null>;authorize:(j:Job,payload:SandboxEmail|null)=>Promise<Permit|null>;finish:(j:Job,r:Finish)=>Promise<{state:string}>};
export async function runNotificationTestSend(key:string,store:NotificationSendStore,send:typeof fetch=fetch,now:()=>number=Date.now){
 if(!/^re_[A-Za-z0-9_-]{10,200}$/.test(key))throw Error("PH_RESEND_TEST_NOT_CONFIGURED");
 const scheduled=await store.schedule(),j=await store.claim();
 if(!j)return {scheduled,processed:0,state:"idle"};
 let payload:SandboxEmail|null;
 try{if(!isSimulatorRecipient(j.quote.testRecipient))throw Error('PH_INVALID_SIMULATOR_RECIPIENT');const m=renderNotification(j.quote,now());payload=m?sandboxEmail(m.subject,m.text,j.quote.testRecipient):null;}
 catch{const r=await store.finish(j,{state:"review",code:"render_failure",providerId:null});return {scheduled,processed:1,state:r.state};}
 // Always compare the newly rendered snapshot with the original frozen payload. No changed retry.
 const permit=await store.authorize(j,payload);
 if(!permit)return {scheduled,processed:1,state:"deferred"};
 const outcome:ResendOutcome=await submitSandboxEmail(key,j.intentId,permit.payload,Date.parse(permit.firstSubmitAt),now(),send);
 const r=await store.finish(j,outcome.state==="accepted"?{state:"accepted",code:"accepted",providerId:outcome.providerId}:{state:outcome.state,code:outcome.code,providerId:null});
 return {scheduled,processed:1,state:r.state};
}
export function notificationTestSendStore(key:string,send:typeof fetch=fetch):NotificationSendStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_NOTIFICATION_TEST_SEND_DISABLED");
 async function rpc(action:string,payload:unknown){
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_notification_test_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_NOTIFICATION_TEST_DB_UNAVAILABLE");return r.json();
 }
 return {schedule:()=>rpc("schedule",{}),claim:()=>rpc("claim",{}),authorize:(j,payload)=>rpc("authorize",{intent:j.intentId,lease:j.lease,payload}),finish:(j,r)=>rpc("finish",{intent:j.intentId,lease:j.lease,...r})};
}

// Shared server-only Supabase Edge ingress. Stripe signatures and a separate
// scheduler capability are the only entry points; no owner or guest data API.
import {runWaitlistTestSend,waitlistTestSendStore} from "./waitlist-test-send.ts";
import {runSmsRehearsal,smsRehearsalStore} from "./sms-rehearsal.ts";
import {runNotificationRehearsal,notificationRehearsalStore} from "./notification-rehearsal.ts";
import {runNotificationTestSend,notificationTestSendStore} from "./notification-test-send.ts";
import {runExternalAudit,externalAuditStore} from "./external-audit-worker.ts";
import {preflightRefund} from "./external-commerce-audit.ts";
import {createHash} from "node:crypto";
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import {discoverUnknownSession,unknownCreationStore} from "./unknown-creation.ts";
import {verifyWebhook,runRecoveryBatch} from "./payment-worker.ts";
import {runRefundBatch} from "./refund-worker.ts";
import {retrieveTestSession} from "./stripe-test.ts";
import {submitTestRefund,retrieveTestRefund} from "./stripe-refund-test.ts";
import {boundedRaw,commerceStore,refundStore,verifySandboxAccount,verifySandboxDatabase,SANDBOX_ACCOUNT_ID} from "./commerce-transport.ts";
const url="https://yozgttytfcfornpsxcie.supabase.co";
type Env=Record<string,string|undefined>;
export function edgeCommerceConfig(env:Env){
 if(env.SUPABASE_URL!==url)return null;
 const stripe=env.POTHEAD_STRIPE_SECRET_KEY,signingSecret=env.POTHEAD_STRIPE_WEBHOOK_SECRET;
 let key:unknown;try{key=JSON.parse(env.SUPABASE_SECRET_KEYS??"{}").default;}catch{return null;}
 if(typeof key!=="string"||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))return null;
 return {key,stripe:typeof stripe==="string"&&/^sk_test_[A-Za-z0-9]+$/.test(stripe)?{secret:stripe}:null,signingSecret:typeof signingSecret==="string"&&/^whsec_[A-Za-z0-9]+$/.test(signingSecret)?signingSecret:null};
}
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function edgeCommerce(req:Request,env:Env,send:typeof fetch=fetch,now:()=>number=()=>Math.floor(Date.now()/1000),defer?:(p:Promise<unknown>)=>void){
 if(req.method!=="POST")return reply({ok:false},405);
 const c=edgeCommerceConfig(env);if(!c)return reply({ok:false},503);
 const signature=req.headers.get("stripe-signature"),token=req.headers.get("x-pothead-scheduler-key");
 if(signature!==null&&token!==null)return reply({ok:false},400);
 async function authorized(action:string,digest:string|null){
  const r=await send(url+"/rest/v1/rpc/pothead_edge_authorize",{method:"POST",headers:{apikey:c!.key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_digest:digest}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_EDGE_DB_UNAVAILABLE");return (await r.json())===true;
 }
 async function payments(){return runRecoveryBatch({stripe:c!.stripe!},commerceStore(c!.key,send),2,(s,id)=>retrieveTestSession(s,id,send));}
 if(signature!==null){
  if(!c.stripe||!c.signingSecret)return reply({ok:false},503);
  const raw=await boundedRaw(req);if(!raw)return reply({ok:false},400);
  let event;try{event=verifyWebhook(raw,signature,c.signingSecret,now());}catch{return reply({ok:false},400);}
  if(!event)return reply({ok:true});
  try{
   if(!await authorized("webhook",null))return reply({ok:false},503);
   await commerceStore(c.key,send).enqueue(event);
   // Durable enqueue precedes acknowledgement. Best-effort processing is
   // optional; the scheduled recovery worker remains the reliability backstop.
   if(defer)defer((async()=>{try{if(await verifySandboxAccount(c.stripe!,send))await payments();}catch{/* durable job remains retryable */}})());
   return reply({ok:true});
  }catch{return reply({ok:false},503);}
 }
 if(!token||!/^[a-f0-9]{64}$/.test(token))return reply({ok:false},403);
 const raw=await boundedRaw(req,128);if(!raw)return reply({ok:false},400);
 let action:string;try{const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));if(!b||Object.keys(b).length!==1||!["probe","tick"].includes(b.action))return reply({ok:false},400);action=b.action;}catch{return reply({ok:false},400);}
 const digest=createHash("sha256").update(token).digest("hex");
 try{
  if(!await authorized(action,digest))return reply({ok:false},403);
  if(action==="probe"){
   // Restricted probe: emit only fixed diagnostic categories, never API errors,
   // key contents, account IDs, raw headers, or Stripe payloads.
   let stripeAccountVerified=false, stripeDiagnostic="missing_or_invalid_test_key",stripeHttpStatus:number|null=null;
   if(c.stripe){
    try{
     const r=await send("https://api.stripe.com/v1/account",{method:"GET",headers:{Authorization:"Bearer "+c.stripe.secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
     stripeHttpStatus=r.status;
     if(r.ok){const a=await r.json();stripeAccountVerified=a?.object==="account"&&a.id===SANDBOX_ACCOUNT_ID;stripeDiagnostic=stripeAccountVerified?"verified":"account_mismatch";}
     else stripeDiagnostic=r.status===401?"key_rejected":r.status===403?"permission_denied":"stripe_http_error";
    }catch{stripeDiagnostic="network_or_runtime_error";}
   }
   return reply({ok:true,stripeAccountVerified,stripeDiagnostic,stripeHttpStatus,databaseVerified:await verifySandboxDatabase(c.key,send),signingSecretConfigured:!!c.signingSecret,resendTestKeyConfigured:/^re_[A-Za-z0-9_-]{10,200}$/.test(env.POTHEAD_RESEND_TEST_API_KEY??""),resendTestKeyDiagnostic:env.POTHEAD_RESEND_TEST_API_KEY===undefined?"missing":env.POTHEAD_RESEND_TEST_API_KEY.length===0?"empty":/^re_[A-Za-z0-9_-]{10,200}$/.test(env.POTHEAD_RESEND_TEST_API_KEY)?"format_valid":env.POTHEAD_RESEND_TEST_API_KEY.trim()!==env.POTHEAD_RESEND_TEST_API_KEY?"surrounding_whitespace":"invalid_format"});
  }
  if(!c.stripe||!c.signingSecret)return reply({ok:false},503);
  const discovery=unknownCreationStore(c.key,send),candidate=await discovery.next();
  const work=await authorized("work",digest),auditEnabled=await authorized("audit",digest);
  // Notification faults cannot abort payment reconciliation or acknowledge an email as sent.
  const emailNotifications=async()=>{
   try{
    const rehearsal=await authorized("notification_rehearsal",digest),reminders=await authorized("notification_reminders",digest),testSend=await authorized("notification_test_send",digest);
    let reminderCount:number|null=null;
    if(reminders){
     const r=await send(url+"/rest/v1/rpc/pothead_notification_reminder_tick",{method:"POST",headers:{apikey:c.key,"Content-Type":"application/json",Accept:"application/json"},body:"{}",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
     if(!r.ok)throw Error("PH_NOTIFICATION_REMINDER_UNAVAILABLE");reminderCount=await r.json();
    }
    const rehearsalResult=rehearsal?await runNotificationRehearsal(notificationRehearsalStore(c.key,send),()=>now()*1000):null;
    const key=env.POTHEAD_RESEND_TEST_API_KEY??"";
    const testResult=testSend?(/^re_[A-Za-z0-9_-]{10,200}$/.test(key)?await runNotificationTestSend(key,notificationTestSendStore(c.key,send),send):{state:"missing_key"}):null;
    return {reminderCount,rehearsal:rehearsalResult,testSend:testResult};
   }catch{return {state:"review"};}
  };
  const notifications=async()=>{
   const email=await emailNotifications();
   let smsRehearsal:Awaited<ReturnType<typeof runSmsRehearsal>>|{state:string}|null=null;
   try{if(await authorized("sms_rehearsal",digest))smsRehearsal=await runSmsRehearsal(smsRehearsalStore(c.key,send),()=>now()*1000);}catch{smsRehearsal={state:"review"};}
   let waitlistRehearsal:unknown=null;
   try{if(await authorized("waitlist_rehearsal",digest)){
    const r=await send(url+"/rest/v1/rpc/pothead_waitlist_rehearsal_tick",{method:"POST",headers:{apikey:c.key,"Content-Type":"application/json",Accept:"application/json"},body:"{}",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
    if(!r.ok)throw Error("PH_WAITLIST_REHEARSAL_UNAVAILABLE");waitlistRehearsal=await r.json();
   }}catch{waitlistRehearsal={state:"review"};}
   let waitlistTestSend:unknown=null;
   try{if(await authorized("waitlist_test_send",digest)){
    const key=env.POTHEAD_RESEND_TEST_API_KEY??"";
    waitlistTestSend=/^re_[A-Za-z0-9_-]{10,200}$/.test(key)?await runWaitlistTestSend(key,waitlistTestSendStore(c.key,send),send):{state:"missing_key"};
   }}catch{waitlistTestSend={state:"review"};}
   return {...email,smsRehearsal,waitlistRehearsal,waitlistTestSend};
  };
  if(!work&&!candidate&&!auditEnabled)return reply({ok:true,idle:true,notifications:await notifications()});
  if(!await verifySandboxAccount(c.stripe,send))return reply({ok:false},503);
  let discoveryResult:string|null=null;
  // One bounded scan per tick, separate from normal leased worker processing.
  if(candidate){try{const r=await discovery.record(candidate.jobId,await discoverUnknownSession(c.stripe,candidate,send));discoveryResult=r.outcome;}catch{discoveryResult="retryable_failure";}}
  const refundEnabled=await authorized("refund",digest);
  const results=await Promise.allSettled([work?payments():Promise.resolve({scheduled:0,completed:0,reviews:0,failed:0}),work&&refundEnabled?runRefundBatch(c.stripe,refundStore(c.key,send),now,(s,q,t)=>submitTestRefund(s,q,t,send),(s,q,id)=>retrieveTestRefund(s,q,id,send),(s,q,a)=>preflightRefund(s,q,a,send)):Promise.resolve({processed:0,state:"disabled"}),auditEnabled?runExternalAudit(c.stripe,externalAuditStore(c.key,send),send):Promise.resolve({processed:0,decision:"disabled"})]);
  return reply({ok:results.every(r=>r.status==="fulfilled"),discovery:discoveryResult,audit:results[2].status==="fulfilled"?results[2].value:null,payments:results[0].status==="fulfilled"?results[0].value:null,refunds:results[1].status==="fulfilled"?results[1].value:null,notifications:await notifications()},results.every(r=>r.status==="fulfilled")?200:503);
 }catch{return reply({ok:false},503);}
}

// PH-051F. Customer test event ingress and bounded leased recovery.
import {verifyWebhook} from "./payment-worker.ts";
import {customerPaymentConfig,customerSettlementWorker,customerTestProvider,type CustomerProvider} from "./customer-payment-orchestration.ts";
import type {StoredCustomerTestQuote} from "./customer-stripe-test";
import type {SessionFacts} from "./payment-contract";
type Job={id:string;reservationId:string;sessionId:string|null;kind:"webhook"|"poll"|"unsent"|"unknown_create";lease:string;attempt:number};
type Store={enqueue:(event:{id:string;holdId:string;sessionId:string})=>Promise<unknown>;schedule:(limit:number)=>Promise<unknown>;claim:()=>Promise<Job|null>;finish:(j:Job,facts:SessionFacts|null)=>Promise<{state:string;code:string}>;fail:(j:Job)=>Promise<unknown>};
export function customerRecoveryConfig(env:Record<string,string|undefined>=process.env){
 const c=customerPaymentConfig(env),signingSecret=env.POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET,workerSecret=env.POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET;
 if(!c||env.POTHEAD_MENU_V2_CUSTOMER_RECOVERY_ENABLED!=="true"||!signingSecret||!/^whsec_[A-Za-z0-9]+$/.test(signingSecret)||!workerSecret||! /^[a-f0-9]{64}$/.test(workerSecret))return null;
 return {...c,signingSecret,workerSecret};
}
export function customerRecoveryStore(key:string,send:typeof fetch=fetch):Store{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_CUSTOMER_RECOVERY_DISABLED");
 async function rpc(action:string,payload:unknown){
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_customer_recovery_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("PH_CUSTOMER_RECOVERY_UNAVAILABLE");
  return r.json();
 }
 return {enqueue:e=>rpc("enqueue",{event:e.id,reservation:e.holdId,session:e.sessionId}),schedule:limit=>rpc("schedule",{limit}),claim:()=>rpc("claim",{}),finish:(j,facts)=>rpc("finish",{job:j.id,lease:j.lease,facts}),fail:j=>rpc("fail",{job:j.id,lease:j.lease})};
}
export async function acceptCustomerWebhook(secret:string,raw:Uint8Array,header:string|null,now:number,store:Pick<Store,"enqueue">){
 let event;try{event=verifyWebhook(raw,header,secret,now,"pothead-v2-customer-test");}catch{return 400;}
 if(!event)return 200;
 try{await store.enqueue(event);return 200;}catch{return 503;}
}
type QuoteReader=(id:string)=>Promise<unknown>;
// Candidate admission guard for an extra sequential claim. The caller must establish
// its own outer deadline from verified infrastructure; no deployed caller opts in yet.
// Reserve 5 x 10s RPC/provider operations (claim/read/retrieve/finish/fail),
// plus 2s heartbeat completion and 3s safety margin. This is an admission estimate,
// not a guarantee of HTTP/body/DB completion or end-to-end runtime.
export const CUSTOMER_RECOVERY_EXTRA_RESERVE_MS=55000;
export function customerRecoveryExtraClaimAllowed(elapsedMs:number,outerBudgetMs:number){
 return Number.isFinite(elapsedMs)&&elapsedMs>=0&&Number.isFinite(outerBudgetMs)&&outerBudgetMs>0&&outerBudgetMs<=60000&&outerBudgetMs-elapsedMs>=CUSTOMER_RECOVERY_EXTRA_RESERVE_MS;
}
// Opt-in preview candidate: 55s hosted HTTP timeout, 5s connection allowance,
// 5s outer safety allowance, then at most 45s from handler entry. Payment I/O
// is capped at 5s/request; reserve 25s for claim/read/retrieve/finish/fail + 5s.
// Existing refund processing and heartbeat semantics are not modified.
export function customerRecoveryTickBudget(send:typeof fetch,startedAt:number,clock=()=>performance.now()){
 if(typeof AbortSignal.any!=="function"||typeof AbortSignal.timeout!=="function"||typeof AbortSignal.prototype.throwIfAborted!=="function")throw Error("PH_CUSTOMER_RECOVERY_DEADLINE_UNSUPPORTED");
 const remaining=()=>45000-(clock()-startedAt);
 const canClaim=()=>{const left=remaining();return Number.isFinite(left)&&left>=30000&&left<=45000;};
 const boundedSend:typeof fetch=async(input,init)=>{
  const left=remaining();
  if(!Number.isFinite(left)||left<=0||left>45000)throw Error("PH_CUSTOMER_RECOVERY_DEADLINE");
  const deadline=AbortSignal.timeout(Math.max(1,Math.ceil(Math.min(5000,left))));
  const signals=[deadline];
  if(input instanceof Request)signals.push(input.signal);
  if(init?.signal)signals.push(init.signal);
  const signal=AbortSignal.any(signals);
  signal.throwIfAborted();
  return send(input,{...init,signal});
 };
 return {send:boundedSend,canClaim};
}
export async function customerRecoveryBatch(store:Store,read:QuoteReader,provider:Pick<CustomerProvider,"retrieve">,limit=1,canClaimExtra?:()=>boolean,canClaimFirst?:()=>boolean){
 if(!Number.isInteger(limit)||limit<1||limit>3)throw Error("PH_INVALID_RECOVERY_LIMIT");
 const scheduled=await store.schedule(100);let completed=0,reviews=0,failed=0;
 for(let i=0;i<limit;i++){
  if(i===0&&canClaimFirst&&!canClaimFirst())throw Error("PH_CUSTOMER_RECOVERY_DEADLINE");
  if(i>0&&canClaimExtra&&(failed>0||reviews>0||!canClaimExtra()))break;
  const j=await store.claim();if(!j)break;
  try{
   let facts:SessionFacts|null=null;
   if(j.kind==="webhook"||j.kind==="poll"){
    const r=await read(j.reservationId) as {id:string;stored:StoredCustomerTestQuote|null};
    if(r?.id!==j.reservationId||!r.stored||!j.sessionId||r.stored.reservation_id!==j.reservationId)throw Error("PH_PAYMENT_REVIEW");
    facts=await provider.retrieve(r.stored,j.sessionId);
   }
   const result=await store.finish(j,facts);
   if(result.state==="review")reviews++;else if(result.state==="done")completed++;else throw Error("PH_CUSTOMER_RECOVERY_UNAVAILABLE");
  }catch{try{await store.fail(j);}catch{/* lease loss or committed finish */}failed++;}
 }
 return {scheduled,completed,reviews,failed};
}
export function runConfiguredCustomerRecovery(c:NonNullable<ReturnType<typeof customerRecoveryConfig>>){
 return customerRecoveryBatch(customerRecoveryStore(c.key),id=>customerSettlementWorker(c.key,id)("read",null),customerTestProvider(c.secret));
}

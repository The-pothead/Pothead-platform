// Customer-only full sandbox refunds. Never accept a browser amount or provider ID.
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import {customerPaymentConfig} from "./customer-payment-orchestration.ts";
import {verifySandboxAccount} from "./commerce-transport.ts";
import type {RefundFacts} from "./stripe-refund-test";
type Job={reservationId:string;requestId:string;paymentIntent:string;amountCents:number;currency:"usd";state:"creating"|"attached";refundId:string|null;firstSubmitEpoch:number;lease:string};
type Facts=Omit<RefundFacts,"metadata">&{metadata:{refund_request_id:string;environment:string;reservation_id:string}};
type Store={claim:(allowSubmit:boolean)=>Promise<unknown>;authorize:(j:Job)=>Promise<boolean>;finish:(j:Job,facts:Facts)=>Promise<unknown>;fail:(j:Job)=>Promise<unknown>};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const intent=/^pi_[A-Za-z0-9]{1,197}$/;
const refund=/^re_[A-Za-z0-9]{1,197}$/;
function validate(v:unknown):Job{
 const j=v as Job;
 if(!j||!uuid.test(j.reservationId)||!uuid.test(j.requestId)||!uuid.test(j.lease)||!intent.test(j.paymentIntent)||j.currency!=="usd"||!Number.isSafeInteger(j.amountCents)||j.amountCents<50||j.amountCents>99999999||!Number.isSafeInteger(j.firstSubmitEpoch)||j.firstSubmitEpoch<=0||!(j.state==="creating"&&j.refundId===null||j.state==="attached"&&typeof j.refundId==="string"&&refund.test(j.refundId)))throw Error("PH_CUSTOMER_REFUND_REVIEW");
 return j;
}
export function customerRefundConfig(env:Record<string,string|undefined>=process.env){
 const c=customerPaymentConfig(env),workerSecret=env.POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET;
 if(!c||env.POTHEAD_MENU_V2_CUSTOMER_RECOVERY_ENABLED!=="true"||!workerSecret||!/^[a-f0-9]{64}$/.test(workerSecret))return null;
 return {...c,workerSecret,allowSubmit:env.POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED==="true"};
}
export function customerRefundStore(key:string,send:typeof fetch=fetch):Store{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_CUSTOMER_REFUND_UNAVAILABLE");
 async function rpc(action:string,payload:unknown){
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_customer_refund_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("PH_CUSTOMER_REFUND_UNAVAILABLE");return r.json();
 }
 return {claim:allowSubmit=>rpc("claim",{allowSubmit}),authorize:j=>rpc("authorize",{id:j.reservationId,lease:j.lease}),finish:(j,facts)=>rpc("finish",{id:j.reservationId,lease:j.lease,facts}),fail:j=>rpc("fail",{id:j.reservationId,lease:j.lease})};
}
export async function customerTestRefund(secret:string,raw:unknown,now:number,send:typeof fetch=fetch):Promise<Facts>{
 const j=validate(raw);
 if(!/^sk_test_[A-Za-z0-9]+$/.test(secret))throw Error("PH_STRIPE_TEST_ONLY");
 const create=j.state==="creating";
 if(create&&(!Number.isSafeInteger(now)||now<j.firstSubmitEpoch||now-j.firstSubmitEpoch>=72000))throw Error("PH_CUSTOMER_REFUND_REVIEW");
 const headers:Record<string,string>={Authorization:"Bearer "+secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"};
 let body:URLSearchParams|undefined;
 if(create){
  headers["Content-Type"]="application/x-www-form-urlencoded";headers["Idempotency-Key"]="pothead-v2-customer-test-refund:"+j.requestId;
  body=new URLSearchParams({payment_intent:j.paymentIntent,amount:String(j.amountCents),"metadata[refund_request_id]":j.requestId,"metadata[reservation_id]":j.reservationId,"metadata[environment]":"pothead-v2-customer-test"});
 }
 const response=await send("https://api.stripe.com/v1/refunds"+(create?"":"/"+encodeURIComponent(j.refundId!)),{method:create?"POST":"GET",headers,body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error("PH_CUSTOMER_REFUND_UNCERTAIN");
 const f=await response.json() as Facts;
 if(!f||typeof f.id!=="string"||!refund.test(f.id)||f.object!=="refund"||f.livemode!==undefined&&f.livemode!==false||f.amount!==j.amountCents||f.currency!=="usd"||f.payment_intent!==j.paymentIntent||f.metadata?.refund_request_id!==j.requestId||f.metadata?.reservation_id!==j.reservationId||f.metadata?.environment!=="pothead-v2-customer-test"||!["pending","requires_action","succeeded","failed","canceled"].includes(f.status)||!create&&f.id!==j.refundId)throw Error("PH_CUSTOMER_REFUND_REVIEW");
 return {id:f.id,object:"refund",amount:f.amount,currency:f.currency,payment_intent:f.payment_intent,metadata:{refund_request_id:j.requestId,reservation_id:j.reservationId,environment:"pothead-v2-customer-test"},status:f.status,...(f.livemode===false?{livemode:false}:{})};
}
// Verify account before claiming. The current lease and gate are rechecked before
// the only mutating provider operation. A lost result retries the SAME request.
export async function runCustomerRefundBatch(secret:string,allowSubmit:boolean,store:Store,send:typeof fetch=fetch,now=()=>Math.floor(Date.now()/1000)){
 if(!await verifySandboxAccount({secret},send))throw Error("PH_SANDBOX_ACCOUNT_UNVERIFIED");
 const raw=await store.claim(allowSubmit);if(raw===null)return {processed:0,state:"idle"};
 const j=validate(raw);
 try{
  if(j.state==="creating"&&(!allowSubmit||await store.authorize(j)!==true))throw Error("PH_CUSTOMER_REFUND_REVIEW");
  const facts=await customerTestRefund(secret,j,now(),send);
  const result=await store.finish(j,facts);
  return {processed:1,result};
 }catch{
  try{await store.fail(j);}catch{/* stale lease or committed finish */}return {processed:1,state:"uncertain"};
 }
}

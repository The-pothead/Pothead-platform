// Server-side customer-test payment orchestration. No public route or webhook handler.
import {paymentCharges,checkoutAmounts} from "./menu-v2-checkout-amounts.ts";
import {CUSTOMER_TEST_ORIGIN,openCustomerTestCheckout,retrieveCustomerTestEvidence,type StoredCustomerTestQuote} from "./customer-stripe-test.ts";
import {verifySandboxAccount} from "./commerce-transport.ts";
import {isTestCheckoutUrl} from "./payment-contract.ts";
import type {SessionFacts} from "./payment-contract";
type Stored=Omit<StoredCustomerTestQuote,"phase">&{phase:"unstarted"|"creating"|"attached"};
type State="reserved"|"unstarted"|"creating"|"attached"|"paid"|"expired_unpaid"|"released";
type Read={id:string;state:State;stored:Stored|null;quote:Parameters<typeof paymentCharges>[0];kitchen:Parameters<typeof paymentCharges>[1]};
type SettlementRead=Pick<Read,"id"|"state"|"stored">;
export type CustomerPaymentWorker=(action:"read"|"stage"|"begin"|"cancel",payload:unknown)=>Promise<unknown>;
export type CustomerSettlementWorker=(action:"read"|"attach"|"reconcile",payload:unknown)=>Promise<unknown>;
export type CustomerProvider={open:(row:StoredCustomerTestQuote)=>Promise<{sessionId:string;url:string}>;retrieve:(row:StoredCustomerTestQuote,id:string)=>Promise<SessionFacts>};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const sid=/^cs_test_[A-Za-z0-9]+$/;
const terminal=["paid","expired_unpaid","released"];
const states=["reserved","unstarted","creating","attached",...terminal];
export function customerPaymentConfig(env:Record<string,string|undefined>=process.env){
 const key=env.POTHEAD_COMMERCE_DB_SECRET,secret=env.POTHEAD_STRIPE_SECRET_KEY;
 if(env.VERCEL_ENV!=="preview"||env.POTHEAD_AUTH_PROJECT_REF!=="yozgttytfcfornpsxcie"||env.POTHEAD_AUTH_URL!=="https://yozgttytfcfornpsxcie.supabase.co"||env.POTHEAD_AUTH_ORIGIN!==CUSTOMER_TEST_ORIGIN||!key||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!secret||!/^sk_test_[A-Za-z0-9]+$/.test(secret))return null;
 return {key,secret,origin:CUSTOMER_TEST_ORIGIN,enabled:env.POTHEAD_MENU_V2_CUSTOMER_ENABLED==="true"&&env.POTHEAD_MENU_V2_CUSTOMER_PAYMENT_ENABLED==="true"};
}
function validId(id:unknown):id is string{return typeof id==="string"&&uuid.test(id);}
function validSid(id:unknown):id is string{return typeof id==="string"&&id.length<=200&&sid.test(id);}
function failure(){throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");}
export function parseCustomerPaymentAction(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("PH_INVALID_CUSTOMER_PAYMENT");
 const b=raw as Record<string,unknown>;
 if(Object.keys(b).length!==2||!Object.hasOwn(b,"action")||!Object.hasOwn(b,"id")||!validId(b.id)||!["status","checkout","cancel"].includes(String(b.action)))throw Error("PH_INVALID_CUSTOMER_PAYMENT");
 return {id:b.id,action:b.action as "status"|"checkout"|"cancel"};
}
async function rpc(key:string,name:string,body:unknown,send:typeof fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
 const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const allowed=["PH_CHECKOUT_SESSION_REQUIRED","PH_INVALID_CUSTOMER_PAYMENT","PH_PICKUP_DETAILS_REQUIRED","PH_V2_CUSTOMER_PAYMENT_DISABLED","PH_PREVIEW_DISABLED","PH_PAYMENT_REVIEW","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STRIPE_RECONCILIATION_REQUIRED"];throw Error(allowed.includes(b?.message)?b.message:"PH_CUSTOMER_PAYMENT_UNCERTAIN");}
 return b;
}
export function customerPaymentWorker(key:string,session:string,proof:string,id:string,send:typeof fetch=fetch):CustomerPaymentWorker{
 if(!validId(session)||!digest.test(proof)||!validId(id))throw Error("PH_CHECKOUT_SESSION_REQUIRED");
 return (action,payload)=>rpc(key,"pothead_menu_v2_customer_payment_worker",{p_action:action,p_session:session,p_digest:proof,p_id:id,p_payload:payload},send);
}
export function customerSettlementWorker(key:string,id:string,send:typeof fetch=fetch):CustomerSettlementWorker{
 if(!validId(id))throw Error("PH_INVALID_CUSTOMER_PAYMENT");
 return (action,payload)=>rpc(key,"pothead_menu_v2_customer_settlement_worker",{p_action:action,p_id:id,p_payload:payload},send);
}
export function customerTestProvider(secret:string):CustomerProvider{
 async function verify(){if(!await verifySandboxAccount({secret}))throw Error("PH_SANDBOX_ACCOUNT_UNVERIFIED");}
 return {open:async row=>{await verify();return openCustomerTestCheckout(secret,row,Math.floor(Date.now()/1000));},retrieve:async(row,id)=>{await verify();return retrieveCustomerTestEvidence(secret,row,id);}};
}
function checkedRead(v:unknown,id:string):SettlementRead{
 const r=v as SettlementRead;
 if(!r||r.id!==id||!states.includes(r.state)||r.stored!==null&&(!r.stored||r.stored.reservation_id!==id||r.stored.return_origin!==CUSTOMER_TEST_ORIGIN||!["unstarted","creating","attached"].includes(r.stored.phase)||(r.stored.phase==="attached"?!validSid(r.stored.session_id):r.stored.session_id!==null)))throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
 if(r.state==="reserved"&&r.stored!==null||["unstarted","creating","attached"].includes(r.state)&&r.stored?.phase!==r.state||["paid","expired_unpaid"].includes(r.state)&&r.stored?.phase!=="attached")throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
 return r;
}
function checkedCustomerRead(v:unknown,id:string):Read{
 const r=checkedRead(v,id) as Read;
 if(!r.quote||!r.kitchen||!Number.isSafeInteger(r.quote.subtotalCents)||r.quote.subtotalCents<0)throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
 return r;
}
function status(r:Read){return {id:r.id,state:r.state,subtotalCents:r.quote.subtotalCents,expiresAt:r.stored?.expires_epoch??null};}
// The browser never supplies provider evidence or a provider session ID.
export async function runCustomerPayment(input:ReturnType<typeof parseCustomerPaymentAction>,enabled:boolean,worker:CustomerPaymentWorker,settlement:CustomerSettlementWorker,provider:CustomerProvider){
 const read=()=>worker("read",null).then(r=>checkedCustomerRead(r,input.id));
 let r=await read();
 if(input.action==="status"||terminal.includes(r.state))return status(r);
 if(input.action==="cancel"){await worker("cancel",null);return status(await read());}
 if(!enabled)throw Error("PH_V2_CUSTOMER_PAYMENT_DISABLED");
 if(r.state==="reserved"){
  const taxable=Object.fromEntries(paymentCharges(r.quote,r.kitchen).map(l=>[l.kind+":"+l.key,false]));
  const amounts=checkoutAmounts(r.quote,r.kitchen,{id:"customer_fictional_sandbox",revision:1,mode:"fictional_no_tax",rateBasisPoints:0,rounding:"order_half_up",taxable});
  await worker("stage",{amounts,origin:CUSTOMER_TEST_ORIGIN});r=await read();
 }
 if(terminal.includes(r.state))return status(r);
 const row=await worker("begin",null) as StoredCustomerTestQuote;
 if(row?.reservation_id!==input.id||row.return_origin!==CUSTOMER_TEST_ORIGIN||!["creating","attached"].includes(row.phase))return failure();
 const session=await provider.open(row);
 if(!validSid(session.sessionId)||!isTestCheckoutUrl(session.url,session.sessionId)||row.phase==="attached"&&row.session_id!==session.sessionId)throw Error("PH_PAYMENT_REVIEW");
 if(row.phase==="creating")await settlement("attach",{session:session.sessionId});
 const result=await read();
 if(terminal.includes(result.state))return status(result);
 if(result.state!=="attached"||result.stored?.session_id!==session.sessionId)return failure();
 return {...status(result),url:session.url};
}
// Called only by a future authenticated event/recovery worker. A candidate ID is
// merely a locator; fresh provider retrieval is required before any settlement.
export async function settleCustomerPayment(id:string,worker:CustomerSettlementWorker,provider:CustomerProvider,candidate?:string){
 if(!validId(id)||candidate!==undefined&&!validSid(candidate))throw Error("PH_INVALID_CUSTOMER_PAYMENT");
 const read=()=>worker("read",null).then(r=>checkedRead(r,id));
 const r=await read();
 if(terminal.includes(r.state))return {id,state:r.state};
 if(!r.stored||r.stored.phase==="unstarted")throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const session=r.stored.session_id??candidate;
 if(!validSid(session)||candidate&&session!==candidate)throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const evidence=await provider.retrieve(r.stored as StoredCustomerTestQuote,session);
 const result=await worker("reconcile",evidence) as {id:string;decision:string};
 if(result?.id!==id||!["wait","confirm_once","already_confirmed","release_once","already_released"].includes(result.decision))throw Error("PH_PAYMENT_REVIEW");
 const next=await read();
 return {id,state:next.state};
}

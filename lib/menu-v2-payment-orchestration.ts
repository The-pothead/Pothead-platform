// Supervised V2 payment orchestration. Never accept a browser price or evidence.
import {paymentCharges,checkoutAmounts} from "./menu-v2-checkout-amounts.ts";
import {v2SandboxSession,retrieveV2SandboxEvidence,type StoredV2Quote} from "./menu-v2-stripe-test.ts";
import {rehearsalConfig} from "./menu-v2-rehearsal-transport.ts";
import {isTestCheckoutUrl} from "./payment-contract.ts";
import type {SessionFacts} from "./payment-contract";
type Stored=Omit<StoredV2Quote,"phase">&{phase:"unstarted"|"creating"|"attached"};
type Read={id:string;state:"reserved"|"unstarted"|"creating"|"attached"|"paid"|"expired_unpaid"|"released";stored:Stored|null;quote:Parameters<typeof paymentCharges>[0];kitchen:Parameters<typeof paymentCharges>[1]};
type Action="read"|"stage"|"begin"|"attach"|"reconcile";
type Worker=(action:Action,payload:unknown)=>Promise<unknown>;
type Provider={open:(row:StoredV2Quote)=>Promise<{sessionId:string;url:string}>;retrieve:(row:StoredV2Quote,id:string)=>Promise<SessionFacts>};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sid=/^cs_test_[A-Za-z0-9]+$/;
export function paymentRehearsalConfig(env:Record<string,string|undefined>=process.env){
 const c=rehearsalConfig(env,true),secret=env.POTHEAD_STRIPE_SECRET_KEY;
 if(!c||!secret||!/^sk_test_[A-Za-z0-9]+$/.test(secret))return null;
 return {...c,secret,enabled:env.POTHEAD_MENU_V2_PAYMENT_ENABLED==="true"&&env.POTHEAD_MENU_V2_REHEARSAL_ENABLED==="true"};
}
export function parsePaymentAction(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 const b=raw as Record<string,unknown>;
 if(typeof b.drop!=="string"||!uuid.test(b.drop)||typeof b.id!=="string"||!uuid.test(b.id)||!["status","checkout","reconcile"].includes(String(b.action)))throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 const keys=b.action==="reconcile"&&Object.hasOwn(b,"session")?["action","drop","id","session"]:["action","drop","id"];
 if(Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||(keys.includes("session")&&(typeof b.session!=="string"||b.session.length>200||!sid.test(b.session))))throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 return {action:b.action as "status"|"checkout"|"reconcile",drop:b.drop,id:b.id,session:typeof b.session==="string"?b.session:undefined};
}
export function paymentWorker(key:string,drop:string,id:string,send:typeof fetch=fetch):Worker{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!uuid.test(drop)||!uuid.test(id))throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 return async(action,payload)=>{
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_payment_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_drop:drop,p_id:id,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  const b=await r.json();if(!r.ok){const allowed=["PH_V2_PAYMENT_DISABLED","PH_PREVIEW_DISABLED","PH_INVALID_V2_PAYMENT_QUOTE","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STRIPE_RECONCILIATION_REQUIRED","PH_PAYMENT_REVIEW"];throw Error(allowed.includes(b?.message)?b.message:"PH_V2_PAYMENT_UNCERTAIN");}return b;
 };
}
export function stripeProvider(secret:string):Provider{return {open:row=>v2SandboxSession(secret,row,Math.floor(Date.now()/1000)),retrieve:(row,id)=>retrieveV2SandboxEvidence(secret,row,id)};}
const terminal=["paid","expired_unpaid","released"];
function readResult(v:unknown,id:string):Read{
 const r=v as Read;
 if(!r||r.id!==id||!["reserved","unstarted","creating","attached",...terminal].includes(r.state)||!r.quote||!r.kitchen||(r.stored!==null&&r.stored?.reservation_id!==id))throw Error("PH_V2_PAYMENT_UNCERTAIN");
 return r;
}
function publicStatus(r:Read){return {id:r.id,state:r.state,subtotalCents:r.quote.subtotalCents,session:r.stored?.session_id??null,expiresAt:r.stored?.expires_epoch??null};}
export async function supervisePayment(input:ReturnType<typeof parsePaymentAction>,origin:string,enabled:boolean,worker:Worker,provider:Provider){
 const read=()=>worker("read",null).then(r=>readResult(r,input.id));
 let r=await read();
 if(input.action==="status"||terminal.includes(r.state))return publicStatus(r);
 if(input.action==="reconcile"){
  if(!r.stored||r.stored.phase==="unstarted")throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
  const id=r.stored.session_id??input.session;
  if(!id||(input.session&&input.session!==id))throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
  const facts=await provider.retrieve(r.stored as StoredV2Quote,id);
  const outcome=await worker("reconcile",facts) as {id:string;decision:string};
  if(outcome?.id!==input.id||!["wait","confirm_once","already_confirmed","release_once","already_released"].includes(outcome.decision))throw Error("PH_PAYMENT_REVIEW");
  return publicStatus(await read());
 }
 if(!enabled)throw Error("PH_V2_PAYMENT_DISABLED");
 if(r.state==="reserved"){
  const taxable=Object.fromEntries(paymentCharges(r.quote,r.kitchen).map(l=>[l.kind+":"+l.key,false]));
  const amounts=checkoutAmounts(r.quote,r.kitchen,{id:"fictional_sandbox",revision:1,mode:"fictional_no_tax",rateBasisPoints:0,rounding:"order_half_up",taxable});
  await worker("stage",{amounts,origin});r=await read();
 }
 if(terminal.includes(r.state))return publicStatus(r);
 if(!r.stored||r.stored.return_origin!==origin)throw Error("PH_PAYMENT_REVIEW");
 const row=await worker("begin",null) as StoredV2Quote;
 if(row?.reservation_id!==input.id||row.return_origin!==origin||!["creating","attached"].includes(row.phase))throw Error("PH_V2_PAYMENT_UNCERTAIN");
 const session=await provider.open(row);
 if(!isTestCheckoutUrl(session.url,session.sessionId))throw Error("PH_PAYMENT_REVIEW");
 if(row.phase==="creating")await worker("attach",{session:session.sessionId});
 const result=await read();
 if(terminal.includes(result.state))return publicStatus(result);
 if(result.state!=="attached"||result.stored?.session_id!==session.sessionId)throw Error("PH_V2_PAYMENT_UNCERTAIN");
 return {...publicStatus(result),url:session.url};
}

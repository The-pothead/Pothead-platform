// Server-only, isolated preview. Never import into a client component.
import {timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";
import {webhookConfig,type JobStore} from "./payment-worker.ts";
import {PREVIEW_ORIGIN,STRIPE_API_VERSION} from "./payment-contract.ts";
import {stripeTestConfig,type StripeTestConfig} from "./stripe-test.ts";
const url="https://yozgttytfcfornpsxcie.supabase.co";
export function commerceConfig(env:Record<string,string|undefined>=process.env){
 const webhook=webhookConfig(env),key=env.POTHEAD_COMMERCE_DB_SECRET;
 if(!webhook||env.POTHEAD_AUTH_URL!==url||env.POTHEAD_COMMERCE_WORKER_ENABLED!=="true"||!key||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))return null;
 return {webhook,key};
}
export function workerAuthorized(header:string|null,secret:string|undefined){
 if(!secret||! /^[a-f0-9]{64}$/.test(secret)||!header||!/^Bearer [a-f0-9]{64}$/.test(header))return false;
 return timingSafeEqual(Buffer.from(header.slice(7)),Buffer.from(secret));
}
export function canonicalCommerceRequest(req:Request){return new URL(req.url).origin===PREVIEW_ORIGIN;}
export function commerceStore(key:string,send:typeof fetch=fetch):JobStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_COMMERCE_DISABLED");
 async function rpc(action:string,payload:unknown){
  const r=await send(url+"/rest/v1/rpc/pothead_commerce_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("PH_COMMERCE_DB_UNAVAILABLE");
  return r.json();
 }
 return {enqueue:e=>rpc("enqueue",{event:e.id,hold:e.holdId,session:e.sessionId}),schedule:limit=>rpc("schedule",{limit}),claim:()=>rpc("claim",{}),finish:(j,facts)=>rpc("finish",{job:j.id,lease:j.lease,facts}),fail:j=>rpc("fail",{job:j.id,lease:j.lease})};
}
export async function boundedRaw(req:Request,limit=256*1024):Promise<Uint8Array|null>{
 if(!req.body)return null;
 const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return null;}chunks.push(value);}
 const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength;}return out;
 }catch{return null;}finally{reader.releaseLock();}
}

export function checkoutStore(key:string,send:typeof fetch=fetch,permanent=false){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_COMMERCE_DISABLED");
 async function call(action:"begin"|"attach",hold:string,session:string|null){
  const r=await send(url+"/rest/v1/rpc/"+(permanent?"pothead_permanent_checkout_worker":"pothead_checkout_worker"),{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_hold:hold,p_session:session}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("PH_CHECKOUT_REVIEW");return r.json();
 }
 return {begin:(id:string)=>call("begin",id,null),attach:(id:string,session:string)=>call("attach",id,session)};
}

export function refundStore(key:string,send:typeof fetch=fetch):import("./refund-worker.ts").RefundJobStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_COMMERCE_DISABLED");
 async function call(action:"schedule"|"claim_guarded"|"finish"|"fail"|"authorize_submit"|"preflight_review",payload:unknown){
  const r=await send(url+"/rest/v1/rpc/pothead_refund_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("PH_REFUND_WORKER_UNAVAILABLE");
  return r.json();
 }
 return {schedule:limit=>call("schedule",{limit}),claim:()=>call("claim_guarded",{}),authorizeSubmit:j=>call("authorize_submit",{request:j.requestId,lease:j.lease,context:j.preflight}),review:j=>call("preflight_review",{request:j.requestId,lease:j.lease}),finish:(j,facts)=>call("finish",{request:j.requestId,lease:j.lease,facts}),fail:j=>call("fail",{request:j.requestId,lease:j.lease})};
}

export const SANDBOX_ACCOUNT_ID="acct_1UjDXh6fw1yRX0kQ";
// Credential presence and account identity can be tested without enabling
// payment, webhook, refund or scheduler gates.
export function sandboxCredentials(env:Record<string,string|undefined>=process.env){
 const key=env.POTHEAD_COMMERCE_DB_SECRET,secret=env.POTHEAD_STRIPE_SECRET_KEY;
 if(env.VERCEL_ENV!=="preview"||env.POTHEAD_AUTH_ENABLED!=="true"||env.POTHEAD_AUTH_PROJECT_REF!=="yozgttytfcfornpsxcie"||env.POTHEAD_AUTH_URL!==url||env.POTHEAD_AUTH_ORIGIN!==PREVIEW_ORIGIN||!key||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!secret||!/^sk_test_[A-Za-z0-9]+$/.test(secret))return null;
 return {stripe:{secret},key};
}
export function supervisedCommerceConfig(env:Record<string,string|undefined>=process.env){
 const c=sandboxCredentials(env),stripe=stripeTestConfig(env);
 return c&&stripe&&env.POTHEAD_COMMERCE_WORKER_ENABLED==="true"&&env.POTHEAD_COMMERCE_MANUAL_RECOVERY_ENABLED==="true"?{...c,stripe}:null;
}
export async function verifySandboxAccount(c:StripeTestConfig,send:typeof fetch=fetch):Promise<boolean>{
 if(!/^sk_test_[A-Za-z0-9]+$/.test(c.secret))return false;
 try{
  const r=await send("https://api.stripe.com/v1/account",{method:"GET",headers:{Authorization:"Bearer "+c.secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)return false;const account=await r.json();
  return account?.object==="account"&&account.id===SANDBOX_ACCOUNT_ID;
 }catch{return false;}
}

/** Read-only permission probe: an intentionally unsupported worker action
 * cannot claim jobs, schedule, reserve, or apply any observation. The exact
 * private gate/dispatcher error proves the secret can reach the preview RPC.
 */
export async function verifySandboxDatabase(key:string,send:typeof fetch=fetch):Promise<boolean>{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))return false;
 try{
  const r=await send(url+"/rest/v1/rpc/pothead_commerce_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:"preflight_read_only",p_payload:{}}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(r.ok)return false;
  const e=await r.json();
  return e?.code==="P0001"&&["PH_COMMERCE_WORKER_DISABLED","PH_INVALID_WORKER_REQUEST"].includes(e.message);
 }catch{return false;}
}

export function checkoutStatusStore(key:string,send:typeof fetch=fetch):import("./checkout-confirmation.ts").StatusStore{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_COMMERCE_DISABLED");
 return async(hold,facts)=>{
  const r=await send(url+"/rest/v1/rpc/pothead_checkout_status_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_hold:hold,p_facts:facts}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("PH_CHECKOUT_STATUS_UNAVAILABLE");return r.json();
 };
}

export async function paidGuestWorker(key:string,code:string,action:"catalog"|"reserve"|"resume"|"status",input?:{drop:string;slot:string;lines:unknown},send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code))throw Error("PH_INVALID_PASS");
 const r=await send(url+"/rest/v1/rpc/pothead_paid_guest_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code,p_action:action,p_drop:input?.drop??null,p_slot:input?.slot??null,p_lines:input?.lines??null}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const allowed=["PH_INVALID_PASS","PH_CHECKOUT_DISABLED","PH_INVALID_CART","PH_INVALID_SLOT","PH_DROP_CLOSED","PH_STALE_PRICE","PH_ITEM_UNAVAILABLE","PH_CAPACITY_DROP","PH_CAPACITY_SLOT","PH_CAPACITY_ITEM","PH_STOCK_SHORTAGE","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STOCK_REQUIRED"];throw Error(allowed.includes(b?.message)?b.message:"PH_GUEST_CHECKOUT_UNAVAILABLE");}
 return b;
}

export async function reservePaidGuestWithContact(key:string,code:string,input:{drop:string;slot:string;lines:unknown;contact:import("./checkout-contact").CheckoutContact},send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code))throw Error("PH_INVALID_PASS");
 const r=await send(url+"/rest/v1/rpc/pothead_paid_guest_contact_reserve",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code,p_drop:input.drop,p_slot:input.slot,p_lines:input.lines,p_contact:input.contact}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const allowed=["PH_INVALID_CONTACT","PH_CONTACT_CONFLICT","PH_INVALID_PASS","PH_CHECKOUT_DISABLED","PH_INVALID_CART","PH_INVALID_SLOT","PH_DROP_CLOSED","PH_STALE_PRICE","PH_ITEM_UNAVAILABLE","PH_CAPACITY_DROP","PH_CAPACITY_SLOT","PH_CAPACITY_ITEM","PH_STOCK_SHORTAGE","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STOCK_REQUIRED"];throw Error(allowed.includes(b?.message)?b.message:"PH_GUEST_CHECKOUT_UNAVAILABLE");}
 return b;
}

// Preference withdrawal does not require checkout, Stripe, or the payment worker to be enabled.
export function smsPreferencesConfig(env:Record<string,string|undefined>=process.env){
 const key=env.POTHEAD_COMMERCE_DB_SECRET;
 return env.VERCEL_ENV==="preview"&&env.POTHEAD_AUTH_ENABLED==="true"&&env.POTHEAD_AUTH_PROJECT_REF==="yozgttytfcfornpsxcie"&&env.POTHEAD_AUTH_URL===url&&env.POTHEAD_AUTH_ORIGIN===PREVIEW_ORIGIN&&key&&/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)?{key}:null;
}
export async function guestSmsPreferences(key:string,code:string,action:"status"|"withdraw",send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code)||!["status","withdraw"].includes(action))throw Error("PH_SMS_PREFERENCES_UNAVAILABLE");
 const r=await send(url+"/rest/v1/rpc/pothead_guest_sms_preferences",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code,p_action:action}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("PH_SMS_PREFERENCES_UNAVAILABLE");
 const b=await r.json();
 if(typeof b?.enabled!=="boolean")throw Error("PH_SMS_PREFERENCES_UNAVAILABLE");
 return {enabled:b.enabled};
}

export async function guestWaitlist(key:string,code:string,action:"status"|"join"|"withdraw",drop:string|null,email:string|null,consent:boolean|null,send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code))throw Error("PH_WAITLIST_UNAVAILABLE");
 const r=await send(url+"/rest/v1/rpc/pothead_guest_waitlist",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code,p_action:action,p_drop:drop,p_email:email,p_consent:consent}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const allowed=["PH_WAITLIST_DISABLED","PH_WAITLIST_UNAVAILABLE","PH_INVALID_WAITLIST","PH_WAITLIST_LIMIT","PH_INVALID_PASS"];throw Error(allowed.includes(b?.message)?b.message:"PH_WAITLIST_UNAVAILABLE");}
 return b;
}

export async function guestPickupVehicle(key:string,code:string,action:"status"|"update",revision:number|null,vehicle:import("./checkout-contact.ts").PickupVehicle|null,send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code))throw Error("PH_PICKUP_UNAVAILABLE");
 const r=await send(url+"/rest/v1/rpc/pothead_guest_pickup_vehicle",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code,p_action:action,p_revision:revision,p_vehicle:vehicle}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const allowed=["PH_PICKUP_UNAVAILABLE","PH_INVALID_PASS","PH_INVALID_VEHICLE","PH_VEHICLE_CONFLICT","PH_VEHICLE_LIMIT"];throw Error(allowed.includes(b?.message)?b.message:"PH_PICKUP_UNAVAILABLE");}
 return b;
}

export async function issueBrowserCheckout(key:string,code:string,prior:string|null,send:typeof fetch=fetch,permanent=false){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code)||(prior!==null&&!/^[a-f0-9]{64}$/.test(prior)))throw Error("PH_INVALID_PASS");
 const r=await send(url+"/rest/v1/rpc/"+(permanent?"pothead_issue_permanent_checkout":"pothead_issue_browser_checkout"),{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code,p_prior:prior}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok||b!==true){const allowed=["PH_CHECKOUT_DISABLED","PH_INVALID_PASS","PH_PASS_LIMIT","PH_EXISTING_ORDER","PH_EXISTING_SESSION"];throw Error(allowed.includes(b?.message)?b.message:"PH_GUEST_CHECKOUT_UNAVAILABLE");}
}

export async function browserOrderHistory(key:string,code:string,send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code))throw Error("PH_INVALID_PASS");
 const r=await send(url+"/rest/v1/rpc/pothead_browser_order_history",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();if(!r.ok)throw Error(b?.message==="PH_INVALID_PASS"?"PH_INVALID_PASS":"PH_HISTORY_UNAVAILABLE");
 if(!Array.isArray(b?.receipts)||b.receipts.length>20)throw Error("PH_HISTORY_UNAVAILABLE");
 return {receipts:b.receipts};
}

export async function receiptRecoveryRpc(key:string,action:"redeem"|"read",digest:string,sessionDigest?:string,send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(digest)||!["redeem","read"].includes(action)||(action==="redeem"&&!/^[a-f0-9]{64}$/.test(sessionDigest??"")))throw Error("PH_RECOVERY_UNAVAILABLE");
 const name=action==="redeem"?"pothead_redeem_receipt_recovery":"pothead_read_recovered_receipt";
 const body=action==="redeem"?{p_digest:digest,p_session_digest:sessionDigest}:{p_session_digest:digest};
 const r=await send(url+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("PH_RECOVERY_UNAVAILABLE");
 return r.json();
}

 // Owner-authenticated rehearsal caller only; database repeats the fictional contact restriction.
export async function prepareFictionalRecovery(key:string,order:string,email:string,digest:string,send:typeof fetch=fetch){
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(order)||email.length>254||!/^[A-Za-z0-9._+-]+@example\.invalid$/.test(email)||!/^[a-f0-9]{64}$/.test(digest))throw Error("PH_RECOVERY_UNAVAILABLE");
 const r=await send(url+"/rest/v1/rpc/pothead_prepare_receipt_recovery",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_order:order,p_email:email,p_digest:digest}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("PH_RECOVERY_UNAVAILABLE");
 return (await r.json())===true;
}

export async function permanentGuestAllowed(key:string,code:string,send:typeof fetch=fetch):Promise<boolean>{
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!/^[a-f0-9]{64}$/.test(code))return false;
 try{const r=await send(url+"/rest/v1/rpc/pothead_permanent_guest_allowed",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_code:code}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});return r.ok&&(await r.json())===true;}catch{return false;}
}

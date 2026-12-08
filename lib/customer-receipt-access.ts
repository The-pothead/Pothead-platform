// Server-only receipt capability. Independent namespace; no payment authorization.
import {createHash} from "node:crypto";
import {checkoutProof} from "./customer-checkout-session.ts";
import {readCustomerTracking} from "./customer-checkout-ui.ts";
export const RECEIPT_COOKIE="__Host-pothead-v2-receipt";
export const RECEIPT_SECONDS=2592000;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
export function receiptProof(value:unknown){
 if(typeof value!=="string"||value.length!==101)return null;
 const [id,secret,...rest]=value.split(".");
 if(rest.length||!uuid.test(id)||! /^[a-f0-9]{64}$/.test(secret))return null;
 return {id,digest:sha("pothead:v2:receipt-proof:v1:"+value)};
}
// Deterministic within the original checkout: retrying a lost cookie response
// produces the same independent receipt capability, not a second credential.
export function deriveReceiptCapability(cookie:unknown,id:string){
 const proof=checkoutProof(cookie);
 if(!proof||!uuid.test(id))throw Error("PH_CHECKOUT_SESSION_REQUIRED");
 const value=id+"."+sha("pothead:v2:receipt-secret:v1:"+id+":"+cookie);
 return {value,proof:receiptProof(value)!,checkout:proof};
}
export function receiptCookieAttributes(now:number,expiresAt:number){
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt-now>RECEIPT_SECONDS)throw Error("PH_RECEIPT_ACCESS_REQUIRED");
 return {httpOnly:true,secure:true,sameSite:"lax" as const,path:"/",maxAge:expiresAt-now};
}
export async function receiptAccess(key:string,value:unknown,checkoutCookie?:unknown,send:typeof fetch=fetch){
 const proof=receiptProof(value),checkout=checkoutCookie===undefined?null:checkoutProof(checkoutCookie);
 if(!proof||checkoutCookie!==undefined&&!checkout||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_RECEIPT_ACCESS_REQUIRED");
 const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_customer_receipt_access_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:checkout?"issue":"read",p_id:proof.id,p_digest:proof.digest,p_session:checkout?.id??null,p_checkout_digest:checkout?.digest??null}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok)throw Error(["PH_RECEIPT_ACCESS_REQUIRED","PH_CHECKOUT_SESSION_REQUIRED"].includes(b?.message)?"PH_RECEIPT_ACCESS_REQUIRED":"PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 if(!b||!Number.isSafeInteger(b.expiresAt)||typeof b.receipt?.dropId!=="string"||!uuid.test(b.receipt.dropId))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 return {receipt:readCustomerTracking(b.receipt,proof.id,b.receipt.dropId),expiresAt:b.expiresAt as number};
}

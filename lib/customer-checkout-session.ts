// PH-051: server-only customer checkout capability primitives.
// No public endpoint, database writes, cookie issuance or payment calls in this module.
import {createHash,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {parseMenuV2QuoteRequest,type MenuV2QuoteRequest} from "./menu-v2-quote-request.ts";

export const CHECKOUT_COOKIE="__Host-pothead-v2-checkout";
export const CHECKOUT_SESSION_SECONDS=2*60*60;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const secretPattern=/^[A-Za-z0-9_-]{43}$/;
const digestPattern=/^[a-f0-9]{64}$/;
type Capability={id:string;secret:string};
export type StoredCheckoutSession={id:string;digest:string;issuedAt:number;expiresAt:number};
export type CheckoutCommand={requestId:string;slotId:string;quote:MenuV2QuoteRequest};
const validEpoch=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0&&n<=253402300799-CHECKOUT_SESSION_SECONDS;
function validSecret(secret:unknown):secret is string{
 if(typeof secret!=="string"||!secretPattern.test(secret))return false;
 const decoded=Buffer.from(secret,"base64url");
 return decoded.length===32&&decoded.toString("base64url")===secret;
}
export function parseCheckoutCapability(value:unknown):Capability|null{
 if(typeof value!=="string"||value.length!==80)return null;
 const parts=value.split(".");
 if(parts.length!==2||!uuid.test(parts[0])||!validSecret(parts[1]))return null;
 return {id:parts[0],secret:parts[1]};
}
function digest(c:Capability){return createHash("sha256").update("pothead:v2:checkout-session:v1\\0"+c.id+"\\0"+c.secret,"utf8").digest("hex");}
export function checkoutProof(value:unknown):{id:string;digest:string}|null{
 const c=parseCheckoutCapability(value);
 return c?{id:c.id,digest:digest(c)}:null;
}
export function issueCheckoutCapability(now:number){
 if(!validEpoch(now))throw Error("PH_INVALID_CHECKOUT_SESSION");
 const c={id:randomUUID(),secret:randomBytes(32).toString("base64url")};
 const stored:StoredCheckoutSession={id:c.id,digest:digest(c),issuedAt:now,expiresAt:now+CHECKOUT_SESSION_SECONDS};
 return {cookieValue:c.id+"."+c.secret,stored};
}
// The caller must obtain stored from trusted persistence, never from request JSON.
// Expiry applies to access, not payment truth or automatic stock release.
export function checkoutSessionMatches(cookieValue:unknown,stored:StoredCheckoutSession|null,now:number):boolean{
 const c=parseCheckoutCapability(cookieValue);
 if(!c||!stored||c.id!==stored.id||!digestPattern.test(stored.digest)||!validEpoch(now)||!validEpoch(stored.issuedAt)||!Number.isSafeInteger(stored.expiresAt)||stored.expiresAt!==stored.issuedAt+CHECKOUT_SESSION_SECONDS||now<stored.issuedAt||now>=stored.expiresAt)return false;
 return timingSafeEqual(Buffer.from(digest(c),"hex"),Buffer.from(stored.digest,"hex"));
}
export function checkoutCookieAttributes(now:number,expiresAt:number){
 if(!validEpoch(now)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt-now>CHECKOUT_SESSION_SECONDS)throw Error("PH_INVALID_CHECKOUT_SESSION");
 return {httpOnly:true,secure:true,sameSite:"lax" as const,path:"/",maxAge:expiresAt-now};
}
// Exact same-origin POST only. A missing/null Origin is not a valid mutation.
export function checkoutSameOrigin(request:Request,configuredOrigin:string):boolean{
 try{
  const allowed=new URL(configuredOrigin);
  return allowed.protocol==="https:"&&allowed.origin===configuredOrigin&&!allowed.username&&!allowed.password&&request.method==="POST"&&new URL(request.url).origin===configuredOrigin&&request.headers.get("origin")===configuredOrigin;
 }catch{return false;}
}
// Client can request a bag and slot, never a subtotal, order state, capability digest or provider facts.
export function parseCheckoutCommand(raw:unknown):CheckoutCommand{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("PH_INVALID_CHECKOUT_COMMAND");
 const b=raw as Record<string,unknown>;
 if(Object.keys(b).length!==3||!["requestId","slotId","quote"].every(k=>Object.hasOwn(b,k))||typeof b.requestId!=="string"||!uuid.test(b.requestId)||typeof b.slotId!=="string"||!uuid.test(b.slotId))throw Error("PH_INVALID_CHECKOUT_COMMAND");
 return {requestId:b.requestId,slotId:b.slotId,quote:parseMenuV2QuoteRequest(b.quote)};
}

import {guestRequestCode} from "../../../../lib/browser-checkout";
import {guestCheckoutAccess,allowGuestCode} from "../../../../lib/permanent-checkout";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,verifySandboxAccount,checkoutStore,checkoutStatusStore,paidGuestWorker,reservePaidGuestWithContact} from "../../../../lib/commerce-transport";
import {ownerTestCheckout,type HoldQuote} from "../../../../lib/owner-checkout";
import {parseCheckoutContact} from "../../../../lib/checkout-contact";
import {confirmCheckout} from "../../../../lib/checkout-confirmation";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export async function POST(req:Request){
 const authorization=await guestCheckoutAccess(req);
 if(!authorization)return reply({ok:false,code:"PH_CHECKOUT_DISABLED"},503);
 const {cfg,c,permanent}=authorization;
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,8192);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  const code=b&&typeof b==="object"&&!Array.isArray(b)?guestRequestCode(req,b):null;
  if(b&&typeof b==="object"&&Object.keys(b).some(k=>!["code","action","drop","slot","lines","contact"].includes(k)))return reply({ok:false},400);
  const count=b&&typeof b==="object"?Object.keys(b).length-(Object.hasOwn(b,"code")?1:0):0;
  if(!b||!code||!["catalog","reserve","resume","status"].includes(b.action))return reply({ok:false,code:"PH_INVALID_PASS"},400);
  if(permanent&&(Object.hasOwn(b,"code")||!await allowGuestCode(c.key,code,permanent)))return reply({ok:false,code:"PH_INVALID_PASS"},403);
  const reserve=b.action==="reserve";
  if(reserve?count!==5||!uuid(b.drop)||!uuid(b.slot)||!Array.isArray(b.lines)||b.lines.length<1||b.lines.length>4:count!==1)return reply({ok:false},400);
  const contact=reserve?parseCheckoutContact(b.contact):null;
  if(permanent&&contact&&(!/@example\.invalid$/i.test(contact.email)||contact.emailMarketingOptIn||contact.smsOrderOptIn))return reply({ok:false,code:"PH_INVALID_CONTACT"},400);
  // Verify pass before contacting Stripe. Only reserve after verifying sandbox identity.
  if(b.action==="catalog")return reply({ok:true,result:await paidGuestWorker(c.key,code,"catalog")});
  const access=await paidGuestWorker(c.key,code,"status");
  if(!await verifySandboxAccount(c.stripe))return reply({ok:false,code:"PH_SANDBOX_ACCOUNT_UNVERIFIED"},503);
  if(b.action==="status"){if(!uuid(access?.reservationId))return reply({ok:true,result:null});return reply({ok:true,result:await confirmCheckout(c.stripe,access.reservationId,checkoutStatusStore(c.key))});}
  const q:HoldQuote=reserve&&contact?await reservePaidGuestWithContact(c.key,code,{drop:b.drop,slot:b.slot,lines:b.lines,contact}):await paidGuestWorker(c.key,code,"resume");
  if(!q||!uuid(q.reservationId))throw Error("PH_GUEST_CHECKOUT_UNAVAILABLE");
  const result=await ownerTestCheckout(c.stripe,{drop:reserve?b.drop:q.reservationId,slot:reserve?b.slot:q.reservationId,key:q.reservationId,lines:reserve?b.lines:[]},{...checkoutStore(c.key,fetch,permanent),reserve:async()=>q});
  return reply({ok:true,result});
 }catch(e){
  const allowed=["PH_INVALID_CONTACT","PH_CONTACT_CONFLICT","PH_INVALID_PASS","PH_CHECKOUT_DISABLED","PH_INVALID_CART","PH_INVALID_SLOT","PH_DROP_CLOSED","PH_STALE_PRICE","PH_ITEM_UNAVAILABLE","PH_CAPACITY_DROP","PH_CAPACITY_SLOT","PH_CAPACITY_ITEM","PH_STOCK_SHORTAGE","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STOCK_REQUIRED"];
  const code=e instanceof Error&&allowed.includes(e.message)?e.message:"PH_GUEST_CHECKOUT_REVIEW";
  return reply({ok:false,code},409);
 }
}

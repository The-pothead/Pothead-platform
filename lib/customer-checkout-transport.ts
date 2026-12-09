// PH-051G: trusted preview storefront transport. Never return raw SQL snapshots, stock budgets or proof digests.
import {CUSTOMER_TEST_ORIGIN} from "./customer-stripe-test.ts";
import {checkoutProof,checkoutSessionMatches,issueCheckoutCapability,parseCheckoutCommand,type StoredCheckoutSession} from "./customer-checkout-session.ts";
import {snapshotMenu} from "./menu-v2-snapshot.ts";
import {reservationRehearsal} from "./menu-v2-reservation.ts";
import type {SnapshotMenu} from "./menu-v2-snapshot";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const keyPattern=/^sb_secret_[A-Za-z0-9_-]{16,200}$/;
const digest=/^[a-f0-9]{64}$/;
type Proof={id:string;digest:string};
type Action="issue"|"session"|"menu"|"reserve"|"recover"|"status"|"current";
export type CheckoutWorker=(action:Action,proof:Proof|null,payload:unknown)=>Promise<unknown>;
export function customerCheckoutConfig(env:Record<string,string|undefined>=process.env){
 const key=env.POTHEAD_COMMERCE_DB_SECRET;
 if(env.VERCEL_ENV!=="preview"||env.POTHEAD_AUTH_PROJECT_REF!=="yozgttytfcfornpsxcie"||env.POTHEAD_AUTH_URL!=="https://yozgttytfcfornpsxcie.supabase.co"||env.POTHEAD_AUTH_ORIGIN!==CUSTOMER_TEST_ORIGIN||!key||!keyPattern.test(key))return null;
 return {key,origin:CUSTOMER_TEST_ORIGIN,enabled:env.POTHEAD_MENU_V2_CUSTOMER_ENABLED==="true"};
}
function validId(v:unknown):v is string{return typeof v==="string"&&uuid.test(v);}
function bad():never{throw Error("PH_INVALID_CHECKOUT_COMMAND");}
function unavailable():never{throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");}
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))return bad();return v as Record<string,unknown>;}
function exact(b:Record<string,unknown>,keys:string[]){if(Object.keys(b).length!==keys.length||!keys.every(k=>Object.hasOwn(b,k)))bad();}
export function parseCustomerCheckoutInput(raw:unknown){
 const b=object(raw);
 switch(b.action){
 case "start":case "current":exact(b,["action"]);return {action:b.action} as {action:"start"|"current"};
 case "menu":exact(b,["action","dropId"]);if(!validId(b.dropId))return bad();return {action:"menu" as const,dropId:b.dropId};
 case "status":exact(b,["action","id"]);if(!validId(b.id))return bad();return {action:"status" as const,id:b.id};
 case "reserve":exact(b,["action","command"]);return {action:"reserve" as const,command:parseCheckoutCommand(b.command)};
 default:return bad();
 }
}
export function customerCheckoutWorker(key:string,send:typeof fetch=fetch):CheckoutWorker{
 if(!keyPattern.test(key))return unavailable();
 return async(action,proof,payload)=>{
  if(proof&&(!validId(proof.id)||!digest.test(proof.digest)))throw Error("PH_CHECKOUT_SESSION_REQUIRED");
  const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_customer_checkout_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_session:proof?.id??null,p_digest:proof?.digest??null,p_payload:payload}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  const b=await r.json();
  if(!r.ok){const known=["PH_PREVIEW_DISABLED","PH_V2_CUSTOMER_DISABLED","PH_CHECKOUT_SESSION_REQUIRED","PH_CHECKOUT_RATE_LIMIT","PH_STOCK_SHORTAGE","PH_MENU_V2_CONFLICT","PH_INVALID_SLOT","PH_DROP_CLOSED","PH_CHECKOUT_ALREADY_HELD","PH_IDEMPOTENCY_CONFLICT","PH_INVALID_CHECKOUT_COMMAND","PH_INVALID_CUSTOMER_RESERVATION"];throw Error(known.includes(b?.message)?b.message:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE");}
  return b;
 };
}
type Slot={id:string;startsAt:string;endsAt:string;remaining:number};
type MenuRead={menu:SnapshotMenu;remaining:Record<string,number>;slots:Slot[];salesCloseAt:string};
function quantity(v:unknown):v is number{return typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=100000000;}
function time(v:unknown):v is string{return typeof v==="string"&&v.length<=64&&Number.isFinite(Date.parse(v));}
export function checkedCustomerMenu(raw:unknown,dropId:string):MenuRead{
 if(raw===null)throw Error("PH_DROP_CLOSED");
 const b=object(raw),drop=object(b.drop);
 if(drop.id!==dropId||typeof drop.label!=="string"||!quantity(drop.capacity)||drop.capacity===0||!time(b.salesCloseAt)||!Array.isArray(b.slots)||b.slots.length>1440)return unavailable();
 const m=snapshotMenu(b.saved,{id:dropId,label:drop.label,capacity:drop.capacity});
 const remaining=object(b.remaining);
 if(Object.keys(remaining).length>1600||!Object.values(remaining).every(quantity)||!quantity(remaining.potato))return unavailable();
 const slots:Slot[]=b.slots.map(raw=>{
  const s=object(raw);
  if(!validId(s.id)||!time(s.startsAt)||!time(s.endsAt)||Date.parse(s.endsAt)<=Date.parse(s.startsAt)||!quantity(s.remaining))return unavailable();
  return {id:s.id,startsAt:s.startsAt,endsAt:s.endsAt,remaining:s.remaining};
 });
 if(new Set(slots.map(s=>s.id)).size!==slots.length)return unavailable();
 return {menu:m,remaining:remaining as Record<string,number>,slots,salesCloseAt:b.salesCloseAt};
}
// Keep published recipe metadata intact; stock hints are advisory, never an authorization.
export function customerMenuProjection(r:MenuRead){
 const {menu,remaining}=r;
 return {menu,slots:r.slots,salesCloseAt:r.salesCloseAt,stock:{
  potatoAvailable:remaining.potato>0,
  soldOutRecipes:menu.catalog.recipes.filter(x=>(remaining["recipe:"+x.key]??0)<=0||remaining.potato<=0).map(x=>x.key),
  soldOutToppings:menu.availability.ingredientKeys.filter(k=>(remaining["ingredient:"+k]??0)<=0),
  soldOutDrinks:menu.availability.drinkKeys.filter(k=>(remaining["drink:"+k]??0)<=0),
  soldOutSides:menu.catalog.sides.filter(s=>s.ingredient===null?(remaining["side:"+s.key]??0)<=0:(remaining["ingredient:"+s.ingredient]??0)<s.eighths*2).map(s=>s.key),
  dessertAvailable:!!menu.availability.dessert&&(remaining.dessert??0)>0,
  containersAvailable:(remaining.container??0)>0
 }};
}
function ownedResult(raw:unknown,id?:string,dropId?:string){
 if(raw===null)return null;
 const r=object(raw);
 if(!validId(r.id)||id!==undefined&&r.id!==id||!validId(r.slotId)||!["held","released","consumed"].includes(String(r.state))||!quantity(r.subtotalCents)||!quantity(r.revision)||r.revision===0)return unavailable();
 const d=r.dropId??dropId;if(!validId(d)||dropId!==undefined&&d!==dropId)return unavailable();
 return {id:r.id,dropId:d,slotId:r.slotId,state:r.state,subtotalCents:r.subtotalCents,revision:r.revision};
}
async function authenticate(cookie:unknown,now:number,worker:CheckoutWorker){
 const proof=checkoutProof(cookie);
 if(!proof)throw Error("PH_CHECKOUT_SESSION_REQUIRED");
 const stored=await worker("session",proof,{}) as StoredCheckoutSession|null;
 if(!checkoutSessionMatches(cookie,stored,now))throw Error("PH_CHECKOUT_SESSION_REQUIRED");
 return {proof,stored:stored!};
}
type Input=ReturnType<typeof parseCustomerCheckoutInput>;
export async function runCustomerCheckout(input:Input,cookie:unknown,now:number,enabled:boolean,worker:CheckoutWorker,rateGuard?:(action:"issue"|"reserve")=>Promise<void>){
 if(input.action==="menu"){
  if(!enabled)throw Error("PH_V2_CUSTOMER_DISABLED");
  return {result:customerMenuProjection(checkedCustomerMenu(await worker("menu",null,{dropId:input.dropId}),input.dropId))};
 }
 if(input.action==="start"){
  if(cookie!==undefined&&cookie!==null&&cookie!==""){
   const {stored}=await authenticate(cookie,now,worker);
   return {result:{expiresAt:stored.expiresAt}};
  }
  if(!enabled)throw Error("PH_V2_CUSTOMER_DISABLED");
  await rateGuard?.("issue");
  const issued=issueCheckoutCapability(now),proof=checkoutProof(issued.cookieValue)!;
  const stored=await worker("issue",proof,{issuedAt:now}) as StoredCheckoutSession|null;
  if(!checkoutSessionMatches(issued.cookieValue,stored,now))return unavailable();
  return {result:{expiresAt:stored!.expiresAt},cookie:{value:issued.cookieValue,expiresAt:stored!.expiresAt}};
 }
 const {proof}=await authenticate(cookie,now,worker);
 if(input.action==="current")return {result:ownedResult(await worker("current",proof,{}))};
 if(input.action==="status")return {result:ownedResult(await worker("status",proof,{id:input.id}),input.id)};
 if(input.action!=="reserve")return bad();
 const {command}=input;
 const recovered=await worker("recover",proof,{id:command.requestId,slotId:command.slotId,quote:command.quote});
 if(recovered!==null)return {result:ownedResult(recovered,command.requestId,command.quote.dropId)};
 if(!enabled)throw Error("PH_V2_CUSTOMER_DISABLED");
 await rateGuard?.("reserve");
 const menu=checkedCustomerMenu(await worker("menu",null,{dropId:command.quote.dropId}),command.quote.dropId);
 if(!menu.slots.some(s=>s.id===command.slotId))throw Error("PH_INVALID_SLOT");
 let envelope;
 try{envelope=reservationRehearsal(command.requestId,command.slotId,command.quote,menu.menu);}catch(e){throw Error(e instanceof Error&&e.message==="PH_STALE_MENU_V2"?"PH_MENU_V2_CONFLICT":"PH_INVALID_CUSTOMER_RESERVATION");}
 return {result:ownedResult(await worker("reserve",proof,envelope),command.requestId,command.quote.dropId)};
}

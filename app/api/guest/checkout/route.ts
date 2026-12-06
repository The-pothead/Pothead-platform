import {cookies} from "next/headers";
import {COOKIE,isOwner,sameOrigin} from "../../../../lib/owner-auth";
import {previewAuth,ownerRpc} from "../../../../lib/preview-api";
import {boundedRaw,supervisedCommerceConfig,verifySandboxAccount,checkoutStore,canonicalCommerceRequest} from "../../../../lib/commerce-transport";
import {StripeCheckoutError} from "../../../../lib/stripe-test";
import {ownerTestCheckout,type CheckoutInput} from "../../../../lib/owner-checkout";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export async function POST(req:Request){
 const c=supervisedCommerceConfig(),cfg=previewAuth();
 if(!c||!cfg||process.env.POTHEAD_COMMERCE_CHECKOUT_ENABLED!=="true"||!canonicalCommerceRequest(req))return reply({ok:false,code:"PH_CHECKOUT_DISABLED"},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 const token=(await cookies()).get(COOKIE)?.value;
 if(!await isOwner(cfg,token))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,8192);if(!raw)return reply({ok:false},400);
 let input:CheckoutInput;
 try{const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));if(!b||Object.keys(b).length!==4||!uuid(b.drop)||!uuid(b.slot)||!uuid(b.key)||!Array.isArray(b.lines)||b.lines.length<1||b.lines.length>4)return reply({ok:false},400);input=b;}catch{return reply({ok:false},400);}
 let refusal:{status:number;data:unknown}|null=null;
 let stage="account";
 try{
  if(!await verifySandboxAccount(c.stripe))return reply({ok:false,code:"PH_SANDBOX_ACCOUNT_UNVERIFIED"},503);
  const store=checkoutStore(c.key);
  const result=await ownerTestCheckout(c.stripe,input,{begin:async id=>{stage="begin";const q=await store.begin(id);stage="create";return q;},attach:async(id,session)=>{stage="attach";return store.attach(id,session);},reserve:async b=>{stage="reserve";const r=await ownerRpc(cfg,token,"checkout_reserve",{p_drop:b.drop,p_slot:b.slot,p_key:b.key,p_lines:b.lines});if(!r.ok){refusal={status:r.status,data:r.data};throw Error("PH_CHECKOUT_REFUSED");}stage="resume";return r.data;}});
  return reply({ok:true,result});
 }catch(error){
  const rejected=refusal as {status:number;data:unknown}|null;
  if(rejected)return reply({ok:false,code:(rejected.data as {code?:string}|null)?.code??"PH_CHECKOUT_REFUSED"},rejected.status);
  const reason=error instanceof StripeCheckoutError?"stripe_response":error instanceof Error&&["PH_STRIPE_RECONCILIATION_REQUIRED","PH_INVALID_PAYMENT_QUOTE","PH_CHECKOUT_REVIEW","PH_STRIPE_TEST_ONLY","PH_CHECKOUT_DISABLED"].includes(error.message)?error.message:"request_uncertain";
  const diagnostic=error instanceof StripeCheckoutError?{stage,reason,status:error.status,stripeCode:error.stripeCode,parameter:error.parameter,requestId:error.requestId}:{stage,reason};
  console.warn("PH_CHECKOUT_DIAGNOSTIC",diagnostic);
  return reply({ok:false,code:"PH_CHECKOUT_REVIEW",diagnostic},409);
 }
}

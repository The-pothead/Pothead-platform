import {cookies} from "next/headers";
import {COOKIE,isOwner,sameOrigin} from "../../../../../lib/owner-auth";
import {boundedRaw,verifySandboxAccount} from "../../../../../lib/commerce-transport";
import {paymentRehearsalConfig,parsePaymentAction,paymentWorker,stripeProvider,supervisePayment} from "../../../../../lib/menu-v2-payment-orchestration";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=paymentRehearsalConfig();if(!c)return reply({ok:false,code:"PH_V2_PAYMENT_DISABLED"},503);
 if(!sameOrigin(c.cfg,req))return reply({ok:false},403);
 if(!await isOwner(c.cfg,(await cookies()).get(COOKIE)?.value))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,4096);if(!raw)return reply({ok:false},400);
 let input:ReturnType<typeof parsePaymentAction>;
 try{input=parsePaymentAction(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));}catch{return reply({ok:false,code:"PH_INVALID_V2_PAYMENT_QUOTE"},400);}
 if(input.action==="checkout"&&!c.enabled)return reply({ok:false,code:"PH_V2_PAYMENT_DISABLED"},503);
 try{
  if(input.action!=="status"&&!await verifySandboxAccount({secret:c.secret}))return reply({ok:false,code:"PH_SANDBOX_ACCOUNT_UNVERIFIED"},503);
  const result=await supervisePayment(input,c.cfg.origin,c.enabled,paymentWorker(c.key,input.drop,input.id),stripeProvider(c.secret));
  return reply({ok:true,previewOnly:true,result});
 }catch(e){
  const code=e instanceof Error?e.message:"";const allowed=["PH_V2_PAYMENT_DISABLED","PH_PREVIEW_DISABLED","PH_INVALID_V2_PAYMENT_QUOTE","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STRIPE_RECONCILIATION_REQUIRED","PH_PAYMENT_REVIEW"];
  return reply({ok:false,code:allowed.includes(code)?code:"PH_V2_PAYMENT_UNCERTAIN"},allowed.includes(code)?409:503);
 }
}

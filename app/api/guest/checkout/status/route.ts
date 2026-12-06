import {cookies} from "next/headers";
import {COOKIE,isOwner,sameOrigin} from "../../../../../lib/owner-auth";
import {previewAuth} from "../../../../../lib/preview-api";
import {boundedRaw,supervisedCommerceConfig,verifySandboxAccount,checkoutStatusStore,canonicalCommerceRequest} from "../../../../../lib/commerce-transport";
import {confirmCheckout} from "../../../../../lib/checkout-confirmation";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=supervisedCommerceConfig(),cfg=previewAuth();
 if(!c||!cfg||!canonicalCommerceRequest(req))return reply({ok:false,code:"PH_CHECKOUT_DISABLED"},503);
 if(!sameOrigin(cfg,req)||!await isOwner(cfg,(await cookies()).get(COOKIE)?.value))return reply({ok:false,code:"PH_OWNER_REQUIRED"},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,256);if(!raw)return reply({ok:false},400);
 let hold:string;
 try{const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));if(!b||Object.keys(b).length!==1||typeof b.hold!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(b.hold))return reply({ok:false},400);hold=b.hold;}catch{return reply({ok:false},400);}
 try{
  if(!await verifySandboxAccount(c.stripe))return reply({ok:false,code:"PH_SANDBOX_ACCOUNT_UNVERIFIED"},503);
  return reply({ok:true,result:await confirmCheckout(c.stripe,hold,checkoutStatusStore(c.key))});
 }catch{return reply({ok:false,code:"PH_CHECKOUT_STATUS_UNAVAILABLE"},503);}
}

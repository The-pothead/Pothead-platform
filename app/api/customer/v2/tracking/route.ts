import {cookies} from "next/headers";
import {CHECKOUT_COOKIE,checkoutProof,checkoutSameOrigin} from "../../../../../lib/customer-checkout-session";
import {customerCheckoutConfig} from "../../../../../lib/customer-checkout-transport";
import {boundedRaw} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerCheckoutConfig();if(!c)return reply({ok:false,code:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE"},503);
 if(!checkoutSameOrigin(req,c.origin))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,1024);if(!raw)return reply({ok:false},400);
 let b;try{b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return reply({ok:false},400);}
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==1||typeof b.id!=="string"||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.id))return reply({ok:false},400);
 const proof=checkoutProof((await cookies()).get(CHECKOUT_COOKIE)?.value);if(!proof)return reply({ok:false,code:"PH_CHECKOUT_SESSION_REQUIRED"},401);
 try{
  const r=await fetch("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_customer_tracking_worker",{method:"POST",headers:{apikey:c.key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_session:proof.id,p_digest:proof.digest,p_id:b.id}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  const result=await r.json();
  if(!r.ok)return reply({ok:false,code:result?.message==="PH_CHECKOUT_SESSION_REQUIRED"?"PH_CHECKOUT_SESSION_REQUIRED":"PH_CUSTOMER_CHECKOUT_UNAVAILABLE"},result?.message==="PH_CHECKOUT_SESSION_REQUIRED"?401:503);
  return reply({ok:true,previewOnly:true,result});
 }catch{return reply({ok:false,code:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE"},503);}
}

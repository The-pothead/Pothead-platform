import {readGuestCookie} from "../../../../lib/browser-checkout";
import {previewAuth} from "../../../../lib/preview-api";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,canonicalCommerceRequest,smsPreferencesConfig,browserOrderHistory} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=smsPreferencesConfig(),cfg=previewAuth();
 if(!c||!cfg||!canonicalCommerceRequest(req))return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,64);if(!raw)return reply({ok:false},400);
 try{
  const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==0)return reply({ok:false},400);
  const code=readGuestCookie(req);if(!code)return reply({ok:true,receipts:[]});
  const result=await browserOrderHistory(c.key,code);
  return reply({ok:true,receipts:result.receipts});
 }catch(e){return reply({ok:false,code:e instanceof Error&&e.message==="PH_INVALID_PASS"?"PH_INVALID_PASS":"PH_HISTORY_UNAVAILABLE"},409);}
}

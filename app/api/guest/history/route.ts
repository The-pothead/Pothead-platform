import {readGuestCookie} from "../../../../lib/browser-checkout";
import {guestPreferencesAccess,allowGuestCode} from "../../../../lib/permanent-checkout";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,browserOrderHistory} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const access=await guestPreferencesAccess(req);
 if(!access)return reply({ok:false},503);
 const {cfg,c,permanent}=access;
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,64);if(!raw)return reply({ok:false},400);
 try{
  const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==0)return reply({ok:false},400);
  const code=readGuestCookie(req);if(!code)return reply({ok:true,receipts:[]});
  if(!await allowGuestCode(c.key,code,permanent))return reply({ok:false,code:"PH_INVALID_PASS"},403);
  const result=await browserOrderHistory(c.key,code);
  return reply({ok:true,receipts:result.receipts});
 }catch(e){return reply({ok:false,code:e instanceof Error&&e.message==="PH_INVALID_PASS"?"PH_INVALID_PASS":"PH_HISTORY_UNAVAILABLE"},409);}
}

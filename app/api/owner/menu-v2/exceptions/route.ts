import {cookies} from "next/headers";
import {COOKIE,sameOrigin} from "../../../../../lib/owner-auth";
import {ownerRpc,ownerWorkspaceConfig} from "../../../../../lib/preview-api";
import {customerCheckoutConfig} from "../../../../../lib/customer-checkout-transport";
import {boundedRaw} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerCheckoutConfig(),owner=ownerWorkspaceConfig();
 if(!c||!owner||owner.origin!==c.origin)return reply({ok:false},503);
 if(!sameOrigin(owner,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,2048);if(!raw)return reply({ok:false},400);
 let b;try{b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return reply({ok:false},400);}
 if(!b||typeof b!=="object"||Array.isArray(b))return reply({ok:false},400);
 const token=(await cookies()).get(COOKIE)?.value;
 if(b.action==="health"&&Object.keys(b).length===1){
  const r=await ownerRpc(owner,token,"menu_v2_customer_recovery_health");
  return reply(r.ok?{ok:true,result:r.data}:{ok:false},r.status);
 }
 if(b.action==="list"&&Object.keys(b).length===2&&Number.isSafeInteger(b.offset)&&b.offset>=0&&b.offset<=10000&&b.offset%20===0){
  const r=await ownerRpc(owner,token,"menu_v2_customer_exceptions",{p_offset:b.offset});
  return reply(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
 }
 if(b.action==="retry"&&Object.keys(b).length===4&&["payment","refund"].includes(b.kind)&&typeof b.target==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(b.target)&&typeof b.request==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.request)){
  if(process.env.POTHEAD_MENU_V2_CUSTOMER_RECOVERY_ENABLED!=="true")return reply({ok:false,code:"PH_V2_CUSTOMER_RECOVERY_DISABLED"},503);
  const r=await ownerRpc(owner,token,"menu_v2_customer_retry_read",{p_kind:b.kind,p_target:b.target,p_request:b.request});
  return reply(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
 }
 return reply({ok:false,code:"PH_INVALID_RECOVERY_REQUEST"},400);
}

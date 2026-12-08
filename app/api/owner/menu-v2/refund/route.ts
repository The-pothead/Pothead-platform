import {cookies} from "next/headers";
import {COOKIE,sameOrigin} from "../../../../../lib/owner-auth";
import {ownerRpc,ownerWorkspaceConfig} from "../../../../../lib/preview-api";
import {customerCheckoutConfig} from "../../../../../lib/customer-checkout-transport";
import {boundedRaw} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export async function POST(req:Request){
 const c=customerCheckoutConfig(),owner=ownerWorkspaceConfig();
 if(!c||!owner||owner.origin!==c.origin)return reply({ok:false,code:"PH_CUSTOMER_REFUND_DISABLED"},503);
 if(!sameOrigin(owner,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,4096);if(!raw)return reply({ok:false},400);
 let b;try{b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return reply({ok:false},400);}
 if(!b||typeof b!=="object"||Array.isArray(b)||!uuid(b.drop)||!uuid(b.id))return reply({ok:false},400);
 if(b.action==="read"){if(Object.keys(b).length!==3)return reply({ok:false},400);}
 else if(b.action==="approve"){if(Object.keys(b).length!==5||!uuid(b.request)||typeof b.reason!=="string"||b.reason!==b.reason.trim()||!b.reason||Array.from(b.reason).length>200||/[\u0000-\u001f\u007f-\u009f]/.test(b.reason))return reply({ok:false},400);if(process.env.POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED!=="true")return reply({ok:false,code:"PH_CUSTOMER_REFUND_DISABLED"},503);}
 else return reply({ok:false},400);
 const r=await ownerRpc(owner,(await cookies()).get(COOKIE)?.value,"menu_v2_customer_refund",{p_action:b.action,p_drop:b.drop,p_id:b.id,p_request:b.action==="approve"?b.request:null,p_reason:b.action==="approve"?b.reason:null});
 return reply(r.ok?{ok:true,result:{...r.data,eligible:r.data?.eligible===true&&process.env.POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED==="true"}}:{ok:false,...r.data},r.status);
}

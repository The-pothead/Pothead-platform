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
 if(!c||!owner||owner.origin!==c.origin)return reply({ok:false,code:"PH_V2_CUSTOMER_DISABLED"},503);
 if(!sameOrigin(owner,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,4096);if(!raw)return reply({ok:false},400);
 let b;try{b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return reply({ok:false},400);}
 if(!b||typeof b!=="object"||Array.isArray(b)||!["read","publish","close"].includes(b.action)||typeof b.drop!=="string"||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.drop)||Object.keys(b).length!==(b.action==="publish"?3:2)||b.action==="publish"&&(!Number.isSafeInteger(b.revision)||b.revision<1||b.revision>2147483647))return reply({ok:false,code:"PH_INVALID_CUSTOMER_PUBLICATION"},400);
 if(b.action==="publish"&&!c.enabled)return reply({ok:false,code:"PH_V2_CUSTOMER_DISABLED"},503);
 const result=await ownerRpc(owner,(await cookies()).get(COOKIE)?.value,"menu_v2_customer_publication",{p_action:b.action,p_drop:b.drop,p_revision:b.action==="publish"?b.revision:null});
 return reply(result.ok?{ok:true,result:result.data}:{ok:false,...result.data},result.status);
}

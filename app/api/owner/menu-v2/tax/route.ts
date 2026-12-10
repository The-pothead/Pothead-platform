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
 const raw=await boundedRaw(req,32768);if(!raw)return reply({ok:false},400);
 let b;try{b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return reply({ok:false},400);}
 if(!b||typeof b!=="object"||Array.isArray(b)||!["read","save","preview"].includes(b.action)||typeof b.drop!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.drop)||!Number.isSafeInteger(b.revision)||b.revision<1||b.revision>2147483647||Object.keys(b).length!==(b.action==="read"?3:4)||b.action!=="read"&&!Object.hasOwn(b,"payload"))return reply({ok:false,code:"PH_INVALID_TAX_POLICY"},400);
 const result=await ownerRpc(owner,(await cookies()).get(COOKIE)?.value,"menu_v2_customer_tax",{p_action:b.action,p_drop:b.drop,p_revision:b.revision,p_payload:b.action==="read"?null:b.payload});
 return reply(result.ok?{ok:true,result:result.data}:{ok:false,...result.data},result.status);
}

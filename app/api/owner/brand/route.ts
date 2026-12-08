import {cookies} from "next/headers";
import {COOKIE,sameOrigin} from "../../../../lib/owner-auth";
import {ownerRpc,ownerWorkspaceConfig} from "../../../../lib/preview-api";
import {customerCheckoutConfig} from "../../../../lib/customer-checkout-transport";
import {boundedRaw} from "../../../../lib/commerce-transport";
import {parseBrandCommand} from "../../../../lib/brand-content";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerCheckoutConfig(),owner=ownerWorkspaceConfig();
 if(!c||!owner||owner.origin!==c.origin)return reply({ok:false},503);
 if(!sameOrigin(owner,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,8192);if(!raw)return reply({ok:false},400);
 let b;try{b=parseBrandCommand(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));}catch{console.warn("PH_BRAND_COMMAND_INVALID");return reply({ok:false,code:"PH_INVALID_BRAND_CONTENT"},400);}
 const token=(await cookies()).get(COOKIE)?.value;
 const r=b.action==="read"?await ownerRpc(owner,token,"brand_content"):await ownerRpc(owner,token,"save_brand_content",{p_request:b.request,p_kind:b.kind,p_key:b.key,p_expected:b.expected,p_status:b.status,p_payload:b.payload,p_starts:b.starts,p_ends:b.ends,p_drop:b.drop,p_order:b.order});
 if(!r.ok)console.warn("PH_BRAND_RPC_FAILED",b.action,r.status,r.data?.code??"unknown");
 return reply(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
}

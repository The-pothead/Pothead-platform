import {cookies} from "next/headers";
import {COOKIE,sameOrigin} from "../../../../../lib/owner-auth";
import {ownerWorkspaceConfig,ownerRpc} from "../../../../../lib/preview-api";
import {snapshotMenu} from "../../../../../lib/menu-v2-snapshot";
import {parseMenuV2QuoteRequest,authoritativePreviewQuote} from "../../../../../lib/menu-v2-quote-request";
import {kitchenPreview} from "../../../../../lib/menu-v2-kitchen";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const cfg=ownerWorkspaceConfig();if(!cfg)return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json"||!req.body)return reply({ok:false},415);
 const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
 let parsed:ReturnType<typeof parseMenuV2QuoteRequest>;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>24576){await reader.cancel();return reply({ok:false},413);}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();parsed=parseMenuV2QuoteRequest(JSON.parse(raw));
 }catch{return reply({ok:false,code:"PH_INVALID_MENU_V2_QUOTE"},400);}finally{reader.releaseLock();}
 const token=(await cookies()).get(COOKIE)?.value;
 const r=await ownerRpc(cfg,token,"menu_v2_drop",{p_drop:parsed.dropId});
 if(!r.ok)return reply({ok:false},r.status);
 if(!r.data?.saved||r.data.drop?.id!==parsed.dropId)return reply({ok:false,code:"PH_STALE_MENU_V2"},409);
 let menu:ReturnType<typeof snapshotMenu>;
 try{menu=snapshotMenu(r.data.saved,r.data.drop);}catch{return reply({ok:false,code:"PH_MENU_V2_UNAVAILABLE"},409);}
 try{
  const quote=authoritativePreviewQuote(parsed,menu);
  // A read-only rehearsal. The result is NOT a reservation, payment amount or inventory hold.
  return reply({ok:true,version:menu.catalog.version,previewOnly:true,quote,kitchen:kitchenPreview(parsed.potatoes,parsed.extras,menu.availability,menu.catalog)});
 }catch(e){return reply({ok:false,code:e instanceof Error&&e.message==="PH_STALE_MENU_V2"?"PH_STALE_MENU_V2":"PH_INVALID_MENU_V2_QUOTE"},409);}
}

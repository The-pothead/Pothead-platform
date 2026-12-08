import {cookies} from "next/headers";
import {COOKIE,isOwner,sameOrigin} from "../../../../../lib/owner-auth";
import {ownerRpc} from "../../../../../lib/preview-api";
import {boundedRaw} from "../../../../../lib/commerce-transport";
import {snapshotMenu} from "../../../../../lib/menu-v2-snapshot";
import {reservationRehearsal} from "../../../../../lib/menu-v2-reservation";
import {parseRehearsalInput,rehearsalConfig,rehearsalWorker} from "../../../../../lib/menu-v2-rehearsal-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=rehearsalConfig(process.env,true);if(!c)return reply({ok:false,code:"PH_V2_REHEARSAL_DISABLED"},503);
 if(!sameOrigin(c.cfg,req))return reply({ok:false},403);
 const token=(await cookies()).get(COOKIE)?.value;
 if(!await isOwner(c.cfg,token))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,24576);if(!raw)return reply({ok:false,code:"PH_INVALID_V2_REHEARSAL"},400);
 let input:ReturnType<typeof parseRehearsalInput>;
 try{input=parseRehearsalInput(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));}catch{return reply({ok:false,code:"PH_INVALID_V2_REHEARSAL"},400);}
 if((input.action==="reserve"||input.action==="slots")&&!rehearsalConfig())return reply({ok:false,code:"PH_V2_REHEARSAL_DISABLED"},503);
 let envelope:ReturnType<typeof reservationRehearsal>|null=null;
 if(input.action==="reserve"){
  const r=await ownerRpc(c.cfg,token,"menu_v2_drop",{p_drop:input.drop});
  if(!r.ok)return reply({ok:false},r.status);
  if(!r.data?.saved||r.data.drop?.id!==input.drop||r.data.drop?.status!=="draft")return reply({ok:false,code:"PH_DRAFT_ONLY"},409);
  try{envelope=reservationRehearsal(input.id,input.slot,input.request,snapshotMenu(r.data.saved,r.data.drop));if(envelope.p_drop!==input.drop)throw Error("PH_INVALID_V2_REHEARSAL");}catch(e){return reply({ok:false,code:e instanceof Error&&e.message==="PH_STALE_MENU_V2"?"PH_STALE_MENU_V2":"PH_INVALID_V2_REHEARSAL"},409);}
 }
 try{
  const result=await rehearsalWorker(c.key,input.action,input.drop,"id" in input?input.id:null,envelope);
  return reply({ok:true,previewOnly:true,result});
 }catch(e){
  const code=e instanceof Error?e.message:"";const known=["PH_PREVIEW_DISABLED","PH_V2_REHEARSAL_DISABLED","PH_INVALID_V2_REHEARSAL","PH_DRAFT_ONLY","PH_MENU_V2_CONFLICT","PH_STOCK_PLAN_REQUIRED","PH_STOCK_SHORTAGE","PH_STOCK_HOLDS_ACTIVE","PH_IDEMPOTENCY_CONFLICT","PH_INVALID_STOCK_DEMAND","PH_INVALID_DROP","PH_PAYMENT_REVIEW"];
  return reply({ok:false,code:known.includes(code)?code:"PH_V2_REHEARSAL_UNCERTAIN"},known.includes(code)?409:503);
 }
}

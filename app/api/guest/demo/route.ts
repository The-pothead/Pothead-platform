import {previewAuth} from "../../../../lib/preview-api";
import {sameOrigin} from "../../../../lib/owner-auth";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const uuid=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export async function POST(req:Request){
 const cfg=previewAuth();if(!cfg)return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json"||!req.body)return reply({ok:false},415);
 const reader=req.body.getReader();let size=0,raw="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply({ok:false},413);}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();const b=JSON.parse(raw);
  if(!b||typeof b!=="object"||Array.isArray(b)||typeof b.code!=="string"||! /^[a-f0-9]{64}$/.test(b.code))return reply({ok:false,code:"PH_INVALID_PASS"},400);
  let endpoint:string,payload:unknown;
  if(b.action==="catalog"&&Object.keys(b).length===2){endpoint="catalog";payload={p_code:b.code};}
  else if(b.action==="place"&&Object.keys(b).length===5&&uuid(b.drop)&&uuid(b.slot)&&Array.isArray(b.lines)){endpoint="place";payload={p_code:b.code,p_drop:b.drop,p_slot:b.slot,p_lines:b.lines};}
  else return reply({ok:false},400);
  // No owner cookie or secret key forwarded. The database validates the scoped pass.
  const r=await fetch(cfg.url+"/rest/v1/rpc/pothead_guest_"+endpoint,{method:"POST",headers:{apikey:cfg.key,"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  const data=await r.json();
  if(!r.ok){const allowed=["PH_INVALID_PASS","PH_PREVIEW_DISABLED","PH_IDEMPOTENCY_CONFLICT","PH_INVALID_CART","PH_INVALID_SLOT","PH_DROP_CLOSED","PH_STALE_PRICE","PH_ITEM_UNAVAILABLE","PH_CAPACITY_DROP","PH_CAPACITY_SLOT","PH_CAPACITY_ITEM","PH_STOCK_SHORTAGE"];return reply({ok:false,code:allowed.includes(data?.message)?data.message:"PH_REQUEST_FAILED"},409);}
  return reply({ok:true,result:data});
 }catch{return reply({ok:false,code:"PH_REQUEST_FAILED"},503);}finally{reader.releaseLock();}
}

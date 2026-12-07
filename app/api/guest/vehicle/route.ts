import {previewAuth} from "../../../../lib/preview-api";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,canonicalCommerceRequest,smsPreferencesConfig,guestPickupVehicle} from "../../../../lib/commerce-transport";
import {parsePickupVehicle} from "../../../../lib/checkout-contact";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=smsPreferencesConfig(),cfg=previewAuth();
 if(!c||!cfg||!canonicalCommerceRequest(req))return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,2048);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!b||typeof b.code!=="string"||!/^[a-f0-9]{64}$/.test(b.code)||!["status","update"].includes(b.action))return reply({ok:false},400);
  if(b.action==="status"?Object.keys(b).length!==2:Object.keys(b).length!==4||!Number.isInteger(b.revision)||b.revision<0||b.revision>50)return reply({ok:false},400);
  const vehicle=b.action==="update"?parsePickupVehicle(b.vehicle):null;
  return reply({ok:true,result:await guestPickupVehicle(c.key,b.code,b.action,b.revision??null,vehicle)});
 }catch(e){const allowed=["PH_PICKUP_UNAVAILABLE","PH_INVALID_PASS","PH_INVALID_VEHICLE","PH_VEHICLE_CONFLICT","PH_VEHICLE_LIMIT"];return reply({ok:false,code:e instanceof Error&&allowed.includes(e.message)?e.message:"PH_PICKUP_UNAVAILABLE"},409);}
}

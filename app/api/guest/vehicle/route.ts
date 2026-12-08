import {guestRequestCode} from "../../../../lib/browser-checkout";
import {guestPreferencesAccess,allowGuestCode} from "../../../../lib/permanent-checkout";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,guestPickupVehicle} from "../../../../lib/commerce-transport";
import {parsePickupVehicle} from "../../../../lib/checkout-contact";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const access=await guestPreferencesAccess(req);
 if(!access)return reply({ok:false},503);
 const {cfg,c,permanent}=access;
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,2048);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  const code=b&&typeof b==="object"&&!Array.isArray(b)?guestRequestCode(req,b):null;
  if(b&&typeof b==="object"&&Object.keys(b).some(k=>!["code","action","revision","vehicle"].includes(k)))return reply({ok:false},400);
  if(permanent&&(!code||Object.hasOwn(b,"code")||!await allowGuestCode(c.key,code,permanent)))return reply({ok:false,code:"PH_INVALID_PASS"},403);
  const count=b&&typeof b==="object"?Object.keys(b).length-(Object.hasOwn(b,"code")?1:0):0;
  if(!b||!code||!["status","update"].includes(b.action))return reply({ok:false},400);
  if(b.action==="status"?count!==1:count!==3||!Number.isInteger(b.revision)||b.revision<0||b.revision>50)return reply({ok:false},400);
  const vehicle=b.action==="update"?parsePickupVehicle(b.vehicle):null;
  return reply({ok:true,result:await guestPickupVehicle(c.key,code,b.action,b.revision??null,vehicle)});
 }catch(e){const allowed=["PH_PICKUP_UNAVAILABLE","PH_INVALID_PASS","PH_INVALID_VEHICLE","PH_VEHICLE_CONFLICT","PH_VEHICLE_LIMIT"];return reply({ok:false,code:e instanceof Error&&allowed.includes(e.message)?e.message:"PH_PICKUP_UNAVAILABLE"},409);}
}

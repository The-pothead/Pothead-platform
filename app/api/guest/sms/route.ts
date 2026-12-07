import {previewAuth} from "../../../../lib/preview-api";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,canonicalCommerceRequest,smsPreferencesConfig,guestSmsPreferences} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=smsPreferencesConfig(),cfg=previewAuth();
 if(!c||!cfg||!canonicalCommerceRequest(req))return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,512);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!b||Object.keys(b).length!==2||typeof b.code!=="string"||!/^[a-f0-9]{64}$/.test(b.code)||!["status","withdraw"].includes(b.action))return reply({ok:false},400);
  return reply({ok:true,result:await guestSmsPreferences(c.key,b.code,b.action)});
 }catch{return reply({ok:false,code:"PH_SMS_PREFERENCES_UNAVAILABLE"},409);}
}

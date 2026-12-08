import {guestRequestCode} from "../../../../lib/browser-checkout";
import {previewAuth} from "../../../../lib/preview-api";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,canonicalCommerceRequest,smsPreferencesConfig,guestWaitlist} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(b:unknown,status=200)=>Response.json(b,{status,headers:{"Cache-Control":"no-store"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export async function POST(req:Request){
 const c=smsPreferencesConfig(),cfg=previewAuth();
 if(!c||!cfg||!canonicalCommerceRequest(req))return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,1024);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  const code=b&&typeof b==="object"&&!Array.isArray(b)?guestRequestCode(req,b):null;
  if(b&&typeof b==="object"&&Object.keys(b).some(k=>!["code","action","drop","email","consent"].includes(k)))return reply({ok:false},400);
  const count=b&&typeof b==="object"?Object.keys(b).length-(Object.hasOwn(b,"code")?1:0):0;
  if(!b||!code||!["status","join","withdraw"].includes(b.action))return reply({ok:false},400);
  if(b.action==="status"?count!==1:b.action==="withdraw"?count!==2||!uuid(b.drop):count!==4||!uuid(b.drop)||typeof b.email!=="string"||b.email.length>254||b.consent!==true)return reply({ok:false},400);
  const email=b.action==="join"?b.email.trim().toLowerCase():null;
  return reply({ok:true,result:await guestWaitlist(c.key,code,b.action,b.drop??null,email,b.consent??null)});
 }catch(e){const allowed=["PH_WAITLIST_DISABLED","PH_WAITLIST_UNAVAILABLE","PH_INVALID_WAITLIST","PH_WAITLIST_LIMIT","PH_INVALID_PASS"];return reply({ok:false,code:e instanceof Error&&allowed.includes(e.message)?e.message:"PH_WAITLIST_UNAVAILABLE"},409);}
}

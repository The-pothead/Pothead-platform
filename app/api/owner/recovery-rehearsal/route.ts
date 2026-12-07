import {cookies} from "next/headers";
import {COOKIE,isOwner,sameOrigin} from "../../../../lib/owner-auth";
import {previewAuth} from "../../../../lib/preview-api";
import {boundedRaw,canonicalCommerceRequest,smsPreferencesConfig,prepareFictionalRecovery} from "../../../../lib/commerce-transport";
import {newRecoveryCredential,receiptRecoveryLink} from "../../../../lib/receipt-recovery";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
export async function POST(req:Request){
 const cfg=previewAuth(),c=smsPreferencesConfig();
 if(!cfg||!c||!canonicalCommerceRequest(req))return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(!await isOwner(cfg,(await cookies()).get(COOKIE)?.value))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,512);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==2||typeof b.order!=="string"||typeof b.email!=="string")return reply({ok:false},400);
  const credential=newRecoveryCredential("challenge");
  if(!await prepareFictionalRecovery(c.key,b.order,b.email,credential.digest))return reply({ok:false},409);
  // Only the authenticated owner receives this deliberately fictional test link.
  // No production contact, outbound mail, payment mutation or public issuance.
  return reply({ok:true,link:receiptRecoveryLink(credential.token)});
 }catch{return reply({ok:false},409);}
}

import {previewAuth} from "../../../../lib/preview-api";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,canonicalCommerceRequest,smsPreferencesConfig,receiptRecoveryRpc} from "../../../../lib/commerce-transport";
import {newRecoveryCredential,recoveryDigest,readRecoveryCookie,recoveryCookie} from "../../../../lib/receipt-recovery";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200,cookie?:string)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer",...(cookie?{"Set-Cookie":cookie}:{})}});
export async function POST(req:Request){
 const cfg=previewAuth(),c=smsPreferencesConfig();
 if(!cfg||!c||!canonicalCommerceRequest(req))return reply({ok:false},503);
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,256);if(!raw)return reply({ok:false},400);
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!b||typeof b!=="object"||Array.isArray(b))return reply({ok:false},400);
  if(b.action==="forget"&&Object.keys(b).length===1)return reply({ok:true},200,recoveryCookie(null));
  if(b.action==="redeem"&&Object.keys(b).length===2&&typeof b.token==="string"&&/^[a-f0-9]{64}$/.test(b.token)){
   const session=newRecoveryCredential("receipt");
   const accepted=await receiptRecoveryRpc(c.key,"redeem",recoveryDigest(b.token,"challenge"),session.digest);
   if(accepted!==true)return reply({ok:false},409);
   return reply({ok:true},200,recoveryCookie(session.token));
  }
  if(b.action==="read"&&Object.keys(b).length===1){
   const token=readRecoveryCookie(req);if(!token)return reply({ok:true,receipt:null});
   const receipt=await receiptRecoveryRpc(c.key,"read",recoveryDigest(token,"receipt"));
   if(!receipt||typeof receipt.orderId!=="string"||!Array.isArray(receipt.lines))return reply({ok:false},409);
   return reply({ok:true,receipt});
  }
  return reply({ok:false},400);
 }catch{return reply({ok:false},409);}
}

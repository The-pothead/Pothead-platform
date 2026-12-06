import {cookies} from "next/headers";
import {COOKIE,isOwner,sameOrigin} from "../../../../lib/owner-auth";
import {previewAuth} from "../../../../lib/preview-api";
import {boundedRaw,canonicalCommerceRequest,supervisedCommerceConfig,sandboxCredentials,verifySandboxAccount,verifySandboxDatabase,commerceStore,refundStore} from "../../../../lib/commerce-transport";
import {runRecoveryBatch} from "../../../../lib/payment-worker";
import {runRefundBatch} from "../../../../lib/refund-worker";
import {sandboxReadiness} from "../../../../lib/sandbox-readiness";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function authorized(req:Request,write=false){
 const cfg=previewAuth();
 if(!cfg||!canonicalCommerceRequest(req))return 503;
 if(write&&!sameOrigin(cfg,req))return 403;
 if(!await isOwner(cfg,(await cookies()).get(COOKIE)?.value))return 403;
 return 200;
}
export async function GET(req:Request){
 const status=await authorized(req);if(status!==200)return reply({ok:false},status);
 return reply({ok:true,readiness:sandboxReadiness()});
}
export async function POST(req:Request){
 const status=await authorized(req,true);if(status!==200)return reply({ok:false},status);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,256);if(!raw)return reply({ok:false},400);
 let action:string;
 try{const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));if(!b||Object.keys(b).length!==1||!["verify","payment","refund"].includes(b.action))return reply({ok:false},400);action=b.action;}catch{return reply({ok:false},400);}
 if(action==="verify"){
  const credentials=sandboxCredentials();
  const [stripeAccountVerified,databaseVerified]=credentials?await Promise.all([verifySandboxAccount(credentials.stripe),verifySandboxDatabase(credentials.key)]):[false,false];
  return reply({ok:true,result:{stripeAccountVerified,databaseVerified}});
 }
 const c=supervisedCommerceConfig();
 if(!c)return reply({ok:false,code:"PH_MANUAL_RECOVERY_DISABLED"},503);
 try{
  if(!await verifySandboxAccount(c.stripe))return reply({ok:false,code:"PH_SANDBOX_ACCOUNT_UNVERIFIED"},503);
  if(action==="refund"){
   if(process.env.POTHEAD_REFUND_WORKER_ENABLED!=="true")return reply({ok:false,code:"PH_REFUND_WORKER_DISABLED"},503);
   return reply({ok:true,result:await runRefundBatch(c.stripe,refundStore(c.key))});
  }
  return reply({ok:true,result:await runRecoveryBatch({stripe:c.stripe},commerceStore(c.key),1)});
 }catch{return reply({ok:false,code:"PH_RECOVERY_UNAVAILABLE"},503);}
}

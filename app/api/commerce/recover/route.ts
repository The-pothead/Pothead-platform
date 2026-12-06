import {runRecoveryBatch} from "../../../../lib/payment-worker";
import {canonicalCommerceRequest,commerceConfig,commerceStore,workerAuthorized} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:Request){
 const headers={"Cache-Control":"no-store"};
 const c=commerceConfig();if(!c||!canonicalCommerceRequest(req))return Response.json({ok:false},{status:503,headers});
 if(!workerAuthorized(req.headers.get("authorization"),process.env.POTHEAD_COMMERCE_WORKER_TOKEN))return Response.json({ok:false},{status:403,headers});
 try{const result=await runRecoveryBatch(c.webhook,commerceStore(c.key),1);return Response.json({ok:true,...result},{headers});}
 catch{return Response.json({ok:false},{status:503,headers});}
}

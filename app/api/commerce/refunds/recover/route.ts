import {runRefundBatch} from "../../../../../lib/refund-worker";
import {canonicalCommerceRequest,commerceConfig,refundStore,workerAuthorized} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:Request){
 const headers={"Cache-Control":"no-store"};
 const c=commerceConfig();
 if(!c||process.env.POTHEAD_REFUND_WORKER_ENABLED!=="true"||!canonicalCommerceRequest(req))return Response.json({ok:false},{status:503,headers});
 if(!workerAuthorized(req.headers.get("authorization"),process.env.POTHEAD_COMMERCE_WORKER_TOKEN))return Response.json({ok:false},{status:403,headers});
 try{return Response.json({ok:true,...await runRefundBatch(c.webhook.stripe,refundStore(c.key))},{headers});}
 catch{return Response.json({ok:false},{status:503,headers});}
}

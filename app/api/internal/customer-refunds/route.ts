import {customerRefundConfig,customerRefundStore,runCustomerRefundBatch} from "../../../../lib/customer-refund-worker";
import {workerAuthorized} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:Request){
 const c=customerRefundConfig(),headers={"Cache-Control":"no-store"};
 if(!c||new URL(req.url).origin!==c.origin)return new Response(null,{status:503,headers});
 if(!workerAuthorized(req.headers.get("authorization"),c.workerSecret))return new Response(null,{status:401,headers});
 try{return Response.json(await runCustomerRefundBatch(c.secret,c.allowSubmit,customerRefundStore(c.key)),{headers});}
 catch{return new Response(null,{status:503,headers});}
}

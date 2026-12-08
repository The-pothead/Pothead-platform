import {customerRecoveryConfig,runConfiguredCustomerRecovery} from "../../../../lib/customer-payment-recovery";
import {workerAuthorized} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:Request){
 const c=customerRecoveryConfig();
 const headers={"Cache-Control":"no-store"};
 if(!c||new URL(req.url).origin!==c.origin)return new Response(null,{status:503,headers});
 if(!workerAuthorized(req.headers.get("authorization"),c.workerSecret))return new Response(null,{status:401,headers});
 try{return Response.json(await runConfiguredCustomerRecovery(c),{headers});}
 catch{return new Response(null,{status:503,headers});}
}

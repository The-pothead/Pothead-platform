import {acceptCustomerWebhook,customerRecoveryConfig,customerRecoveryStore} from "../../../../lib/customer-payment-recovery";
import {boundedRaw} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(req:Request){
 const c=customerRecoveryConfig();
 if(!c||new URL(req.url).origin!==c.origin)return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});
 const raw=await boundedRaw(req);
 if(!raw)return new Response(null,{status:400,headers:{"Cache-Control":"no-store"}});
 const status=await acceptCustomerWebhook(c.signingSecret,raw,req.headers.get("stripe-signature"),Math.floor(Date.now()/1000),customerRecoveryStore(c.key));
 return new Response(null,{status,headers:{"Cache-Control":"no-store"}});
}

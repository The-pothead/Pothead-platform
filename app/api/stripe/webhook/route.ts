import {acceptWebhook} from "../../../../lib/payment-worker";
import {boundedRaw,canonicalCommerceRequest,commerceConfig,commerceStore} from "../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(req:Request){
 const c=commerceConfig();if(!c||!canonicalCommerceRequest(req))return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});
 const raw=await boundedRaw(req);if(!raw)return new Response(null,{status:400});
 const result=await acceptWebhook(c.webhook,raw,req.headers.get("stripe-signature"),Math.floor(Date.now()/1000),commerceStore(c.key));
 return new Response(null,{status:result.status,headers:{"Cache-Control":"no-store"}});
}

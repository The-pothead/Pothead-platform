import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {CHECKOUT_COOKIE,checkoutCookieAttributes,checkoutSameOrigin} from "../../../../../lib/customer-checkout-session";
import {customerCheckoutConfig,customerCheckoutWorker,parseCustomerCheckoutInput,runCustomerCheckout} from "../../../../../lib/customer-checkout-transport";
import {customerCheckoutRateGuard} from "../../../../../lib/customer-checkout-rate";
import {boundedRaw} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerCheckoutConfig();
 if(!c)return reply({ok:false,code:"PH_V2_CUSTOMER_DISABLED"},503);
 if(!checkoutSameOrigin(req,c.origin))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,24576);if(!raw)return reply({ok:false,code:"PH_INVALID_CHECKOUT_COMMAND"},400);
 let input:ReturnType<typeof parseCustomerCheckoutInput>;
 try{input=parseCustomerCheckoutInput(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));}catch{return reply({ok:false,code:"PH_INVALID_CHECKOUT_COMMAND"},400);}
 try{
  const outcome=await runCustomerCheckout(input,(await cookies()).get(CHECKOUT_COOKIE)?.value,Math.floor(Date.now()/1000),c.enabled,customerCheckoutWorker(c.key),customerCheckoutRateGuard(process.env,req.headers,c.key));
  const response=reply({ok:true,previewOnly:true,result:outcome.result});
  if("cookie" in outcome&&outcome.cookie)response.cookies.set(CHECKOUT_COOKIE,outcome.cookie.value,checkoutCookieAttributes(Math.floor(Date.now()/1000),outcome.cookie.expiresAt));
  return response;
 }catch(e){
  const code=e instanceof Error?e.message:"";
  const status=code==="PH_CHECKOUT_SESSION_REQUIRED"?401:code==="PH_CHECKOUT_RATE_LIMIT"?429:["PH_STOCK_SHORTAGE","PH_MENU_V2_CONFLICT","PH_INVALID_SLOT","PH_DROP_CLOSED","PH_CHECKOUT_ALREADY_HELD","PH_IDEMPOTENCY_CONFLICT","PH_INVALID_CHECKOUT_COMMAND","PH_INVALID_CUSTOMER_RESERVATION"].includes(code)?409:503;
  if(status===429)return NextResponse.json({ok:false,code},{status,headers:{"Cache-Control":"no-store","Retry-After":"600"}});
  return reply({ok:false,code:status===503&&!["PH_V2_CUSTOMER_DISABLED","PH_PREVIEW_DISABLED"].includes(code)?"PH_CUSTOMER_CHECKOUT_UNAVAILABLE":code},status);
 }
}

import {cookies} from "next/headers";
import {CHECKOUT_COOKIE,checkoutSameOrigin,checkoutProof} from "../../../../../lib/customer-checkout-session";
import {customerPaymentConfig,parseCustomerPaymentAction,customerPaymentWorker,customerSettlementWorker,customerTestProvider,runCustomerPayment} from "../../../../../lib/customer-payment-orchestration";
import {boundedRaw} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerPaymentConfig();if(!c)return reply({ok:false,code:"PH_V2_CUSTOMER_PAYMENT_DISABLED"},503);
 if(!checkoutSameOrigin(req,c.origin))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,4096);if(!raw)return reply({ok:false},400);
 let input:ReturnType<typeof parseCustomerPaymentAction>;
 try{input=parseCustomerPaymentAction(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));}catch{return reply({ok:false,code:"PH_INVALID_CUSTOMER_PAYMENT"},400);}
 const proof=checkoutProof((await cookies()).get(CHECKOUT_COOKIE)?.value);
 if(!proof)return reply({ok:false,code:"PH_CHECKOUT_SESSION_REQUIRED"},401);
 if(input.action==="checkout"&&!c.enabled)return reply({ok:false,code:"PH_V2_CUSTOMER_PAYMENT_DISABLED"},503);
 try{return reply({ok:true,previewOnly:true,result:await runCustomerPayment(input,c.enabled,customerPaymentWorker(c.key,proof.id,proof.digest,input.id),customerSettlementWorker(c.key,input.id),customerTestProvider(c.secret))});}
 catch(e){const code=e instanceof Error?e.message:"";const status=code==="PH_CHECKOUT_SESSION_REQUIRED"?401:["PH_PICKUP_DETAILS_REQUIRED","PH_INVALID_CUSTOMER_PAYMENT","PH_PAYMENT_REVIEW","PH_IDEMPOTENCY_CONFLICT","PH_RESERVATION_WINDOW","PH_STRIPE_RECONCILIATION_REQUIRED"].includes(code)?409:503;return reply({ok:false,code:status===503?"PH_CUSTOMER_PAYMENT_UNCERTAIN":code},status);}
}

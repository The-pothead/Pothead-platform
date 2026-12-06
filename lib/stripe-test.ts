// Server-only candidate. No route imports this module until transactional holds
// and signed webhook verification are implemented. No live keys accepted.
import {STRIPE_API_VERSION,PREVIEW_ORIGIN,checkoutParameters,type TestQuote,type SessionFacts} from "./payment-contract.ts";
type Env=Record<string,string|undefined>;
export type StripeTestConfig={secret:string};
export function stripeTestConfig(env:Env=process.env):StripeTestConfig|null{
 if(env.VERCEL_ENV!=="preview"||env.POTHEAD_STRIPE_TEST_ENABLED!=="true"||env.POTHEAD_AUTH_ENABLED!=="true"||env.POTHEAD_AUTH_PROJECT_REF!=="yozgttytfcfornpsxcie"||env.POTHEAD_AUTH_ORIGIN!==PREVIEW_ORIGIN||!/^sk_test_[A-Za-z0-9]+$/.test(env.POTHEAD_STRIPE_SECRET_KEY??""))return null;
 return {secret:env.POTHEAD_STRIPE_SECRET_KEY!};
}
function assertConfig(c:StripeTestConfig){if(!/^sk_test_[A-Za-z0-9]+$/.test(c.secret))throw Error("PH_STRIPE_TEST_ONLY");}
export class StripeCheckoutError extends Error {
 readonly status:number;readonly stripeCode:string;readonly parameter:string;readonly requestId:string;
 constructor(status:number,stripeCode:string,parameter:string,requestId:string){super("PH_STRIPE_REQUEST_UNCERTAIN");this.name="StripeCheckoutError";this.status=status;this.stripeCode=stripeCode;this.parameter=parameter;this.requestId=requestId;}
}
// Never retain raw error messages, payloads, headers, URLs or customer details.
const safeIdentifier=(v:unknown,pattern:RegExp)=>typeof v==="string"&&v.length<=100&&pattern.test(v)?v:"unknown";
async function stripeRequest(c:StripeTestConfig,path:string,method:"GET"|"POST",send:typeof fetch,body?:URLSearchParams,key?:string){
 assertConfig(c);
 const headers:Record<string,string>={Authorization:"Bearer "+c.secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"};
 if(body){headers["Content-Type"]="application/x-www-form-urlencoded";if(!key)throw Error("PH_STRIPE_KEY_REQUIRED");headers["Idempotency-Key"]=key;}
 const response=await send("https://api.stripe.com/v1/checkout/sessions"+path,{method,headers,body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!response.ok){
  let e:{code?:unknown;param?:unknown}|undefined;
  try{e=(await response.json())?.error;}catch{/* non-JSON upstream */}
  throw new StripeCheckoutError(response.status,safeIdentifier(e?.code,/^[a-z0-9_]+$/),safeIdentifier(e?.param,/^[a-zA-Z0-9_\[\].]+$/),safeIdentifier(response.headers.get("request-id"),/^req_[A-Za-z0-9]+$/));
 }
 return response.json();
}
export async function createTestSession(c:StripeTestConfig,q:TestQuote,nowSeconds:number,send:typeof fetch=fetch){
 const body=checkoutParameters(q);
 // Absolute expiry and stable parameters must be retained in persistent storage.
 // Never create/retry with a new key after the session deadline or after Stripe's retention window.
 if(!Number.isSafeInteger(nowSeconds)||nowSeconds<q.createdAt||q.expiresAt-nowSeconds<30*60)throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const r=await stripeRequest(c,"","POST",send,body,"pothead-test-checkout:"+q.reservationId);
 return validateOpenSession(q,r);
}
function validateOpenSession(q:TestQuote,r:Partial<SessionFacts>&{url?:string}){
 if(!r||r.livemode!==false||typeof r.id!=="string"||!/^cs_test_[A-Za-z0-9]+$/.test(r.id)||r.client_reference_id!==q.reservationId||r.amount_subtotal!==q.subtotalCents||r.amount_total!==q.subtotalCents||r.currency!=="usd"||r.expires_at!==q.expiresAt||r.status!=="open"||r.payment_status!=="unpaid"||r.mode!=="payment"||r.metadata?.reservation_id!==q.reservationId||r.metadata?.environment!=="pothead-test"||r.total_details?.amount_tax!==0||r.total_details?.amount_discount!==0||r.total_details?.amount_shipping!==0||typeof r.url!=="string")throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const u=new URL(r.url);if(u.origin!=="https://checkout.stripe.com"||u.username||u.password||!u.pathname.startsWith("/c/pay/"))throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 return {sessionId:r.id as string,url:r.url as string};
}
export async function retrieveTestSession(c:StripeTestConfig,id:string,send:typeof fetch=fetch):Promise<SessionFacts>{
 if(!/^cs_test_[A-Za-z0-9]+$/.test(id))throw Error("PH_STRIPE_TEST_ONLY");
 const r=await stripeRequest(c,"/"+encodeURIComponent(id),"GET",send);
 if(!r||r.id!==id||r.livemode!==false||r.object!=="checkout.session")throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 // Explicit allowlist. Do not return Stripe's customer data, payment details or raw event.
 return {id:r.id,livemode:r.livemode,mode:r.mode,status:r.status,payment_status:r.payment_status,currency:r.currency,amount_subtotal:r.amount_subtotal,amount_total:r.amount_total,client_reference_id:r.client_reference_id,metadata:{reservation_id:r.metadata?.reservation_id,environment:r.metadata?.environment},expires_at:r.expires_at,payment_intent:r.payment_intent,total_details:{amount_tax:r.total_details?.amount_tax,amount_discount:r.total_details?.amount_discount,amount_shipping:r.total_details?.amount_shipping}};
}

export async function resumeTestSession(c:StripeTestConfig,q:TestQuote,id:string,send:typeof fetch=fetch){
 if(!/^cs_test_[A-Za-z0-9]+$/.test(id))throw Error('PH_STRIPE_TEST_ONLY');
 const r=await stripeRequest(c,'/'+encodeURIComponent(id),'GET',send);
 if(!r||r.id!==id||r.object!=='checkout.session')throw Error('PH_STRIPE_RECONCILIATION_REQUIRED');
 return validateOpenSession(q,r);
}

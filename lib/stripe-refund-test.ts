// PH-032A server-only candidate. No routes or live keys.
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import type {StripeTestConfig} from "./stripe-test.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const intent=/^pi_[A-Za-z0-9]{1,197}$/;
const refund=/^re_[A-Za-z0-9]{1,197}$/;
const statuses=new Set(["pending","requires_action","succeeded","failed","canceled"]);
export type RefundQuote={requestId:string;orderId:string;paymentIntent:string;amountCents:number;currency:"usd";cancelOrder:boolean;state:string;refundId:string|null;firstSubmitEpoch:number|null};
export type RefundFacts={id:string;object:"refund";amount:number;currency:string;payment_intent:string;metadata:{refund_request_id:string;environment:string};status:string;livemode?:boolean};
function validate(q:RefundQuote){
 if(!uuid.test(q.requestId)||!uuid.test(q.orderId)||!intent.test(q.paymentIntent)||q.currency!=="usd"||!Number.isSafeInteger(q.amountCents)||q.amountCents<1||q.amountCents>4000000||typeof q.cancelOrder!=="boolean")throw Error("PH_INVALID_REFUND_QUOTE");
}
function normalize(q:RefundQuote,r:unknown):RefundFacts{
 if(!r||typeof r!=="object")throw Error("PH_REFUND_REVIEW");
 const f=r as RefundFacts;
 // Stripe Refund objects may omit livemode. Provenance is the test-key HTTPS
 // API call; reject explicit live mode and independently bind immutable fields.
 if(typeof f.id!=="string"||!refund.test(f.id)||f.object!=="refund"||f.livemode===true||f.amount!==q.amountCents||f.currency!=="usd"||f.payment_intent!==q.paymentIntent||f.metadata?.refund_request_id!==q.requestId||f.metadata?.environment!=="pothead-test"||!statuses.has(f.status)||(q.refundId!==null&&f.id!==q.refundId))throw Error("PH_REFUND_REVIEW");
 return {id:f.id,object:"refund",amount:f.amount,currency:f.currency,payment_intent:f.payment_intent,metadata:{refund_request_id:f.metadata.refund_request_id,environment:f.metadata.environment},status:f.status,...(f.livemode===false?{livemode:false}:{})};
}
async function request(c:StripeTestConfig,path:string,send:typeof fetch,body?:URLSearchParams,key?:string){
 if(!/^sk_test_[A-Za-z0-9]+$/.test(c.secret))throw Error("PH_STRIPE_TEST_ONLY");
 const headers:Record<string,string>={Authorization:"Bearer "+c.secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"};
 if(body){if(!key)throw Error("PH_REFUND_KEY_REQUIRED");headers["Content-Type"]="application/x-www-form-urlencoded";headers["Idempotency-Key"]=key;}
 const r=await send("https://api.stripe.com/v1/refunds"+path,{method:body?"POST":"GET",headers,body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("PH_REFUND_UNCERTAIN");
 return r.json();
}
export async function submitTestRefund(c:StripeTestConfig,q:RefundQuote,now:number,send:typeof fetch=fetch){
 validate(q);
 // Must persist submitting + firstSubmitEpoch before network. Conservative
 // 20-hour ceiling within Stripe's minimum 24-hour idempotency retention.
 if(q.state!=="submitting"||q.refundId!==null||!Number.isSafeInteger(q.firstSubmitEpoch)||!Number.isSafeInteger(now)||now<q.firstSubmitEpoch!||now-q.firstSubmitEpoch!>=72000)throw Error("PH_REFUND_REVIEW");
 const body=new URLSearchParams({payment_intent:q.paymentIntent,amount:String(q.amountCents),"metadata[refund_request_id]":q.requestId,"metadata[environment]":"pothead-test"});
 return normalize(q,await request(c,"",send,body,"pothead-test-refund:"+q.requestId));
}
export async function retrieveTestRefund(c:StripeTestConfig,q:RefundQuote,id:string,send:typeof fetch=fetch){
 validate(q);if(!refund.test(id)||(q.refundId!==null&&q.refundId!==id))throw Error("PH_REFUND_REVIEW");
 return normalize({...q,refundId:id},await request(c,"/"+encodeURIComponent(id),send));
}

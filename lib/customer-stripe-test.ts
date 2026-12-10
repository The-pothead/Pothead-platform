// Customer-only Stripe test adapter; no public route or live credentials.
// Only fictional zero-tax quotes are accepted until real tax parity is validated.
import {STRIPE_API_VERSION,isTestCheckoutUrl} from "./payment-contract.ts";
import {v2PaymentQuote,decideV2Payment,type V2PaymentQuote} from "./menu-v2-payment-contract.ts";
import type {SessionFacts} from "./payment-contract";
export type StoredCustomerTestQuote={reservation_id:string;amounts:V2PaymentQuote["amounts"];created_epoch:number;expires_epoch:number;return_origin:string;phase:"creating"|"attached";session_id:string|null};
export const CUSTOMER_TEST_ORIGIN="https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app";
const originPattern=/^https:\/\/[a-z0-9-]+\.vercel\.app$/;
const secretPattern=/^sk_test_[A-Za-z0-9]+$/;
function validated(row:StoredCustomerTestQuote){
 const q=v2PaymentQuote(row.reservation_id,row.amounts,row.created_epoch,row.expires_epoch);
 if(q.expiresAt!==row.expires_epoch||q.amounts.policy.mode!=="fictional_no_tax"||q.amounts.taxCents!==0||q.amounts.taxableCents!==0||!originPattern.test(row.return_origin)||row.return_origin!==CUSTOMER_TEST_ORIGIN||!["creating","attached"].includes(row.phase)||(row.phase==="creating"?row.session_id!==null:!/^cs_test_[A-Za-z0-9]+$/.test(row.session_id??"")))throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 return q;
}
export function customerTestSessionParameters(row:StoredCustomerTestQuote){
 const q=validated(row),a=q.amounts;
 // Collapse charges by their stable identity, not by mutable catalog prices.
 // Zero-value water and customization details remain in the stored receipt.
 const lines=a.lines.filter(l=>l.cents>0);
 if(!lines.length||lines.length>100||a.totalCents>99999999)throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 const p=new URLSearchParams({mode:"payment",client_reference_id:q.reservationId,"metadata[reservation_id]":q.reservationId,"metadata[environment]":"pothead-v2-customer-test","payment_intent_data[metadata][reservation_id]":q.reservationId,"payment_intent_data[metadata][environment]":"pothead-v2-customer-test","allowed_payment_method_types[0]":"card","automatic_tax[enabled]":"false","adaptive_pricing[enabled]":"false",allow_promotion_codes:"false",expires_at:String(q.expiresAt),success_url:row.return_origin+"/checkout?testCheckout=returned",cancel_url:row.return_origin+"/checkout?testCheckout=cancelled"});
 for(let i=0;i<lines.length;i++){const l=lines[i];if(typeof l.label!=="string"||!l.label.trim()||l.label.length>240)throw Error("PH_INVALID_V2_PAYMENT_QUOTE");const base="line_items["+i+"]";p.set(base+"[quantity]","1");p.set(base+"[price_data][currency]","usd");p.set(base+"[price_data][unit_amount]",String(l.cents));p.set(base+"[price_data][product_data][name]","TEST — "+l.label);}
 return p;
}
export async function openCustomerTestCheckout(secret:string,row:StoredCustomerTestQuote,now:number,send:typeof fetch=fetch){
 if(!secretPattern.test(secret))throw Error("PH_STRIPE_TEST_ONLY");
 const q=validated(row),creating=row.phase==="creating";
 if(!Number.isSafeInteger(now)||now<q.createdAt||(creating&&q.expiresAt-now<1800))throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const headers:Record<string,string>={Authorization:"Bearer "+secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"};
 const body=creating?customerTestSessionParameters(row):undefined;
 if(creating){headers["Content-Type"]="application/x-www-form-urlencoded";headers["Idempotency-Key"]="pothead-v2-customer-test-checkout:"+q.reservationId;}
 const r=await send("https://api.stripe.com/v1/checkout/sessions"+(creating?"":"/"+encodeURIComponent(row.session_id!)),{method:creating?"POST":"GET",headers,body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const s=await r.json() as SessionFacts&{object?:string;url?:string};
 if(!s||s.object!=="checkout.session"||typeof s.id!=="string"||s.id.length>200||(!creating&&s.id!==row.session_id)||decideV2Payment({quote:q,sessionId:s.id,hold:"held",confirmedPaymentIntent:null},s,"pothead-v2-customer-test")!=="wait"||s.status!=="open"||s.payment_status!=="unpaid"||!isTestCheckoutUrl(s.url,s.id))throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 return {sessionId:s.id,url:s.url};
}

/** Read a known test session directly from Stripe; never trust a client or webhook
 * body as evidence. The candidate ID must subsequently match the frozen quote.
 * This module has no route/worker entry point. */
export async function retrieveCustomerTestEvidence(secret:string,row:StoredCustomerTestQuote,candidateId:string,send:typeof fetch=fetch):Promise<SessionFacts>{
 if(!secretPattern.test(secret))throw Error("PH_STRIPE_TEST_ONLY");
 const q=validated(row);
 if(!/^cs_test_[A-Za-z0-9]+$/.test(candidateId)||candidateId.length>200||(row.phase==="attached"&&candidateId!==row.session_id))throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const r=await send("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(candidateId),{method:"GET",headers:{Authorization:"Bearer "+secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 const s=await r.json() as SessionFacts&{object?:string};
 if(!s||s.object!=="checkout.session"||s.id!==candidateId||decideV2Payment({quote:q,sessionId:candidateId,hold:"held",confirmedPaymentIntent:null},s,"pothead-v2-customer-test")==="manual_review")throw Error("PH_STRIPE_RECONCILIATION_REQUIRED");
 return {id:s.id,livemode:s.livemode,mode:s.mode,status:s.status,payment_status:s.payment_status,currency:s.currency,amount_subtotal:s.amount_subtotal,amount_total:s.amount_total,client_reference_id:s.client_reference_id,metadata:{reservation_id:s.metadata.reservation_id,environment:s.metadata.environment},expires_at:s.expires_at,payment_intent:s.payment_intent,total_details:{amount_tax:s.total_details.amount_tax,amount_discount:s.total_details.amount_discount,amount_shipping:s.total_details.amount_shipping}};
}

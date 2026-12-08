// PH-030A: pure commerce contract. Not connected to public checkout or fulfillment.
export const STRIPE_API_VERSION="2026-11-18.endive";
export const PREVIEW_ORIGIN="https://the-pothead-git-ph-011-application-foundation-v-and-l.vercel.app";
export const CHECKOUT_WINDOW_SECONDS=35*60;
// Preserve the exact previously submitted payload for the sole legacy sandbox hold.
export const LEGACY_CHECKOUT_RESERVATION="96c8a882-ba76-4d90-89dc-a1d62fa6b044";
export type QuoteLine={menuId:string;name:string;quantity:number;unitCents:number};
export type TestQuote={reservationId:string;lines:QuoteLine[];subtotalCents:number;taxMode:"fictional-no-tax";currency:"usd";expiresAt:number;createdAt:number};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function quoteFromStoredLines(reservationId:string,lines:readonly QuoteLine[],createdAt:number,salesCutoff:number):TestQuote{
 if(!uuid.test(reservationId)||!Number.isSafeInteger(createdAt)||createdAt<=0||!Number.isSafeInteger(salesCutoff)||salesCutoff<createdAt+CHECKOUT_WINDOW_SECONDS||!Array.isArray(lines)||lines.length<1||lines.length>4)throw Error("PH_INVALID_PAYMENT_QUOTE");
 const ids=new Set<string>();let subtotal=0,quantity=0;
 const safe=lines.map(l=>{
  if(!l||typeof l.menuId!=="string"||!/^[a-z][a-z0-9-]{0,62}$/.test(l.menuId)||ids.has(l.menuId)||typeof l.name!=="string"||l.name.trim().length<1||l.name.length>120||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>4||!Number.isSafeInteger(l.unitCents)||l.unitCents<1||l.unitCents>1000000)throw Error("PH_INVALID_PAYMENT_QUOTE");
  ids.add(l.menuId);quantity+=l.quantity;subtotal+=l.quantity*l.unitCents;
  return {menuId:l.menuId,name:l.name,quantity:l.quantity,unitCents:l.unitCents};
 }).sort((a,b)=>a.menuId.localeCompare(b.menuId));
 if(quantity>4||subtotal<50)throw Error("PH_INVALID_PAYMENT_QUOTE");
 return {reservationId,lines:safe,subtotalCents:subtotal,taxMode:"fictional-no-tax",currency:"usd",createdAt,expiresAt:createdAt+CHECKOUT_WINDOW_SECONDS};
}
export const PERMANENT_CHECKOUT_ORIGIN="https://the-pothead.vercel.app";
export function checkoutParameters(q:TestQuote,origin:string=PREVIEW_ORIGIN){
 if(origin!==PREVIEW_ORIGIN&&origin!==PERMANENT_CHECKOUT_ORIGIN)throw Error("PH_INVALID_CHECKOUT_ORIGIN");
 // Build only from trusted, stored, immutable quote. Never pass raw browser cart.
 const validated=quoteFromStoredLines(q.reservationId,q.lines,q.createdAt,q.expiresAt);
 if(q.taxMode!=="fictional-no-tax"||q.currency!=="usd"||q.subtotalCents!==validated.subtotalCents||q.expiresAt!==validated.expiresAt)throw Error("PH_INVALID_PAYMENT_QUOTE");
 const legacy=[LEGACY_CHECKOUT_RESERVATION,"cd2564f3-c6ce-4c00-ad8c-d9fd6f6ac9cb","63c58588-ade4-4aa5-9319-009703cb02ac"].includes(q.reservationId);
 if(legacy&&origin!==PREVIEW_ORIGIN)throw Error("PH_INVALID_CHECKOUT_ORIGIN");
 const p=new URLSearchParams({mode:"payment",client_reference_id:q.reservationId,"metadata[reservation_id]":q.reservationId,"metadata[environment]":"pothead-test","payment_intent_data[metadata][reservation_id]":q.reservationId,[legacy?"payment_method_types[0]":"allowed_payment_method_types[0]"]:"card","automatic_tax[enabled]":"false","adaptive_pricing[enabled]":"false",allow_promotion_codes:"false",expires_at:String(q.expiresAt),success_url:origin+(legacy?"/owner":"/guest/checkout")+"?checkout=returned",cancel_url:origin+(legacy?"/owner":"/guest/checkout")+"?checkout=cancelled"});
 validated.lines.forEach((l,i)=>{p.set("line_items["+i+"][quantity]",String(l.quantity));p.set("line_items["+i+"][price_data][currency]","usd");p.set("line_items["+i+"][price_data][unit_amount]",String(l.unitCents));p.set("line_items["+i+"][price_data][product_data][name]","TEST — "+l.name);});
 return p;
}
export type HoldState="held"|"released"|"converted";
export type ReconciliationDecision="wait"|"confirm_once"|"release_once"|"already_confirmed"|"already_released"|"manual_review";
export type PaymentRecord={quote:TestQuote;sessionId:string|null;hold:HoldState;confirmedPaymentIntent:string|null};
export type SessionFacts={id:string;livemode:boolean;mode:string;status:string;payment_status:string;currency:string;amount_subtotal:number;amount_total:number;client_reference_id:string;metadata:{reservation_id:string;environment:string};expires_at:number;payment_intent:string|null;total_details:{amount_tax:number;amount_discount:number;amount_shipping:number}};
export function decidePayment(record:PaymentRecord,session:SessionFacts):ReconciliationDecision{
 const q=record.quote;
 if(!record.sessionId||session.id!==record.sessionId||!/^cs_test_[A-Za-z0-9]+$/.test(session.id)||session.livemode!==false||session.mode!=="payment"||session.currency!==q.currency||session.amount_subtotal!==q.subtotalCents||session.amount_total!==q.subtotalCents||session.client_reference_id!==q.reservationId||session.metadata?.reservation_id!==q.reservationId||session.metadata?.environment!=="pothead-test"||session.expires_at!==q.expiresAt||session.total_details?.amount_tax!==0||session.total_details?.amount_discount!==0||session.total_details?.amount_shipping!==0)return "manual_review";
 if(session.status==="complete"&&session.payment_status==="paid"&&typeof session.payment_intent==="string"&&/^pi_[A-Za-z0-9]+$/.test(session.payment_intent)){
  if(record.hold==="converted")return record.confirmedPaymentIntent===session.payment_intent?"already_confirmed":"manual_review";
  return record.hold==="held"&&!record.confirmedPaymentIntent?"confirm_once":"manual_review";
 }
 // Never release merely because the local timer or a redirect says checkout ended.
 if(session.status==="expired"&&session.payment_status==="unpaid"&&!record.confirmedPaymentIntent){
  return record.hold==="held"?"release_once":record.hold==="released"?"already_released":"manual_review";
 }
 if((session.status==="open"||session.status==="complete")&&session.payment_status==="unpaid"&&record.hold==="held"&&!record.confirmedPaymentIntent)return "wait";
 return "manual_review";
}

// Stripe currently returns both /c/pay/ and /g/pay/ hosted test links.
// Require the exact Stripe origin and a single test-session path segment.
export function isTestCheckoutUrl(value:unknown,sessionId?:string):value is string{
 if(typeof value!=="string"||value.length>8192)return false;
 try{
  const u=new URL(value);
  const match=/^\/(?:c|g)\/pay\/(cs_test_[A-Za-z0-9]+)$/.exec(u.pathname);
  return u.origin==="https://checkout.stripe.com"&&!u.username&&!u.password&&!!match&&(sessionId===undefined||match[1]===sessionId);
 }catch{return false;}
}

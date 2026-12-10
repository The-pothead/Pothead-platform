// Pure evidence contract for the future V2 Stripe test worker.
// Never invoke provider API or convert inventory from this module.
import type {checkoutAmounts} from "./menu-v2-checkout-amounts";
import type {SessionFacts} from "./payment-contract";
export type Amounts=ReturnType<typeof checkoutAmounts>;
export type V2PaymentQuote={reservationId:string;amounts:Amounts;createdAt:number;expiresAt:number};
export type V2PaymentRecord={quote:V2PaymentQuote;sessionId:string|null;hold:"held"|"released"|"converted";confirmedPaymentIntent:string|null};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const integer=(v:unknown,min=0,max=100000000):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export function v2PaymentQuote(reservationId:string,amounts:Amounts,createdAt:number,salesCutoff:number):V2PaymentQuote{
 if(!uuid.test(reservationId)||!amounts||amounts.currency!=="usd"||!integer(createdAt,1,Number.MAX_SAFE_INTEGER-2100)||!integer(salesCutoff,createdAt+2100,Number.MAX_SAFE_INTEGER)||!integer(amounts.subtotalCents,0)||!integer(amounts.taxCents)||!integer(amounts.totalCents,50)||amounts.subtotalCents+amounts.taxCents!==amounts.totalCents||!Array.isArray(amounts.lines)||amounts.lines.length<1)throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 // Recheck the immutable amount snapshot before handing it to any worker.
 const p=amounts.policy;
 if(!p||!integer(p.rateBasisPoints,0,10000)||!integer(p.revision,1,2147483647)||typeof p.id!=="string"||!["configured","fictional_no_tax"].includes(p.mode)||!["order_half_up","line_half_up"].includes(p.rounding)||p.mode==="fictional_no_tax"&&p.rateBasisPoints!==0)throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 const ids=new Set<string>();let sub=0,taxable=0,lineTax=0;
 const round=(n:number)=>Math.floor((n*p.rateBasisPoints+5000)/10000);
 for(const l of amounts.lines){
  if(!l||typeof l.id!=="string"||ids.has(l.id)||!integer(l.cents)||typeof l.taxable!=="boolean")throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
  ids.add(l.id);sub+=l.cents;if(l.taxable){taxable+=l.cents;lineTax+=round(l.cents);}
 }
 if(sub!==amounts.subtotalCents||taxable!==amounts.taxableCents||(p.rounding==="order_half_up"?round(taxable):lineTax)!==amounts.taxCents)throw Error("PH_INVALID_V2_PAYMENT_QUOTE");
 return {reservationId,amounts:structuredClone(amounts),createdAt,expiresAt:createdAt+2100};
}
export function decideV2Payment(record:V2PaymentRecord,session:SessionFacts,environment:"pothead-v2-test"|"pothead-v2-customer-test"="pothead-v2-test"){
 const q=record.quote,a=q.amounts;
 if(!record.sessionId||session.id!==record.sessionId||!/^cs_test_[A-Za-z0-9]+$/.test(session.id)||session.livemode!==false||session.mode!=="payment"||session.currency!==a.currency||session.amount_subtotal!==a.subtotalCents||session.amount_total!==a.totalCents||session.client_reference_id!==q.reservationId||session.metadata?.reservation_id!==q.reservationId||session.metadata?.environment!==environment||session.expires_at!==q.expiresAt||session.total_details?.amount_tax!==a.taxCents||session.total_details?.amount_discount!==0||session.total_details?.amount_shipping!==0)return "manual_review" as const;
 if(session.status==="complete"&&session.payment_status==="paid"&&typeof session.payment_intent==="string"&&/^pi_[A-Za-z0-9]+$/.test(session.payment_intent)){
  if(record.hold==="converted")return record.confirmedPaymentIntent===session.payment_intent?"already_confirmed":"manual_review";
  return record.hold==="held"&&!record.confirmedPaymentIntent?"confirm_once":"manual_review";
 }
 if(session.status==="expired"&&session.payment_status==="unpaid"&&session.payment_intent===null&&!record.confirmedPaymentIntent)return record.hold==="held"?"release_once":record.hold==="released"?"already_released":"manual_review";
 if((session.status==="open"||session.status==="complete")&&session.payment_status==="unpaid"&&record.hold==="held"&&!record.confirmedPaymentIntent)return "wait";
 return "manual_review";
}

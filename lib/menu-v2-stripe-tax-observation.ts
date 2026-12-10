// PAY-07 offline Stripe-shaped observation parser. No network, credentials,
// creation params, settlement, or actual provider provenance is asserted.
// Input is a fictional fixture for a dedicated non-customer tax experiment.
import {v2PaymentQuote,type Amounts} from "./menu-v2-payment-contract.ts";
type Dict=Record<string,unknown>;
type LineBinding={priceId:string;reference:string};
const obj=(v:unknown):v is Dict=>!!v&&typeof v==="object"&&!Array.isArray(v);
const cents=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=99999999;
const token=(v:unknown,prefix:string):v is string=>typeof v==="string"&&v.length<=200&&v.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(v)&&v.length>prefix.length;
const invalid=():never=>{throw Error("PH_TAX_OBSERVATION_INVALID");};
/** The price-to-charge binding must eventually come from a trusted immutable
 * experiment manifest, never from an untrusted response or line description.
 * Restrict to one fully enumerated page (at most 100 positive charges). */
export function normalizeFictionalStripeTaxObservation(amounts:Amounts,input:{experimentId:string;sessionId:string;bindings:LineBinding[];session:unknown;page:unknown}){
 const a=v2PaymentQuote(input.experimentId,amounts,1800000000,1800002100).amounts;
 if(a.policy.mode!=="configured"||a.taxCents<=0||!token(input.sessionId,"cs_test_"))invalid();
 const expected=a.lines.filter(l=>l.cents>0);
 const references=new Set(expected.map(l=>l.id)),mapping=new Map<string,string>(),bound=new Set<string>();
 if(expected.length<1||expected.length>100||!Array.isArray(input.bindings)||input.bindings.length!==expected.length)invalid();
 for(const b of input.bindings){
  if(!b||!token(b.priceId,"price_")||!references.has(b.reference)||bound.has(b.reference)||mapping.has(b.priceId))invalid();
  mapping.set(b.priceId,b.reference);bound.add(b.reference);
 }
 const s=input.session;
 if(!obj(s))return invalid();
 const meta=s.metadata,t=s.total_details,auto=s.automatic_tax;
 if(s.object!=="checkout.session"||s.id!==input.sessionId||s.livemode!==false||s.mode!=="payment"||s.currency!=="usd"||s.status!=="open"||s.payment_status!=="unpaid"||s.payment_intent!==null||s.client_reference_id!==input.experimentId||!obj(meta)||meta.environment!=="fictional_tax_parity"||meta.experiment_id!==input.experimentId||!obj(auto)||auto.enabled!==false||!obj(t)||t.amount_discount!==0||t.amount_shipping!==0||!cents(t.amount_tax)||!cents(s.amount_subtotal)||!cents(s.amount_total))return invalid();
 if(s.amount_subtotal+t.amount_tax!==s.amount_total)return invalid();
 const p=input.page;
 if(!obj(p)||p.object!=="list"||p.has_more!==false||p.url!=="/v1/checkout/sessions/"+input.sessionId+"/line_items"||!Array.isArray(p.data)||p.data.length!==expected.length)return invalid();
 const ids=new Set<string>(),seen=new Set<string>(),lines:{reference:string;subtotalCents:number;taxCents:number;totalCents:number}[]=[];
 for(const row of p.data){
  if(!obj(row)||row.object!=="item"||!token(row.id,"li_")||ids.has(row.id)||row.quantity!==1||row.currency!=="usd"||row.amount_discount!==0||!cents(row.amount_subtotal)||!cents(row.amount_tax)||!cents(row.amount_total)||row.amount_subtotal+row.amount_tax!==row.amount_total||!obj(row.price))return invalid();
  const price=row.price;
  if(!token(price.id,"price_")||price.object!=="price"||price.livemode!==false||price.currency!=="usd"||price.type!=="one_time"||price.billing_scheme!=="per_unit"||price.tax_behavior!=="exclusive"||price.unit_amount!==row.amount_subtotal)return invalid();
  const reference=mapping.get(price.id);
  if(!reference||seen.has(reference))return invalid();
  ids.add(row.id);seen.add(reference);
  lines.push({reference,subtotalCents:row.amount_subtotal,taxCents:row.amount_tax,totalCents:row.amount_total});
 }
 if(lines.reduce((n,l)=>n+l.subtotalCents,0)!==s.amount_subtotal||lines.reduce((n,l)=>n+l.taxCents,0)!==t.amount_tax||lines.reduce((n,l)=>n+l.totalCents,0)!==s.amount_total)return invalid();
 return {environment:"fictional_tax_parity" as const,currency:"usd" as const,livemode:false as const,complete:true,subtotalCents:s.amount_subtotal,taxCents:t.amount_tax,totalCents:s.amount_total,discountCents:0,shippingCents:0,lines};
}

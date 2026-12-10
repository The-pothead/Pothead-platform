// Offline PAY-07 parity candidate. No API credentials, fetch, provider mutation,
// settlement decision, public route, or publication permission.
import {checkoutAmounts,paymentCharges,type TaxPolicy,type Charge} from "./menu-v2-checkout-amounts.ts";
import {v2PaymentQuote,type Amounts} from "./menu-v2-payment-contract.ts";
type Quote=Parameters<typeof checkoutAmounts>[0];
type Kitchen=Parameters<typeof checkoutAmounts>[1];
const kinds=["potato","topping","container","combo","side","drink"] as const;
type CategoryPolicy=Omit<TaxPolicy,"taxable"|"mode">&{mode:"configured";taxable:Record<Charge["kind"],boolean>};
type Totals={subtotalCents:number;taxableCents:number;taxCents:number;totalCents:number};
type Line={reference:string;subtotalCents:number;taxCents:number;totalCents:number};
type Evidence={environment:"fictional_tax_parity";currency:"usd";livemode:false;complete:boolean;subtotalCents:number;taxCents:number;totalCents:number;discountCents:number;shippingCents:number;lines:Line[]};
const round=(cents:number,bps:number)=>Math.floor((cents*bps+5000)/10000);
const fail=()=>{throw Error("PH_TAX_PARITY_CANDIDATE_INVALID");};
/** Expand an explicitly configured category-wide policy into charge keys.
 * Item-specific exceptions require a different approved policy contract. */
export function categoryTaxParityCandidate(q:Quote,k:Kitchen,p:CategoryPolicy){
 if(!p||p.mode!=="configured"||!Number.isSafeInteger(p.rateBasisPoints)||p.rateBasisPoints<=0||p.rateBasisPoints>10000||!p.taxable||typeof p.taxable!=="object"||Array.isArray(p.taxable)||Object.keys(p.taxable).length!==kinds.length||!kinds.every(kind=>Object.hasOwn(p.taxable,kind)&&typeof p.taxable[kind]==="boolean"))fail();
 const charges=paymentCharges(q,k);
 const taxable=Object.fromEntries(charges.map(c=>[c.kind+":"+c.key,p.taxable[c.kind]]));
 const amounts=checkoutAmounts(q,k,{...p,taxable});
 return {amounts,calculatorLines:charges.map(c=>({id:c.id,kind:c.kind,cents:c.cents})),categoryPolicy:structuredClone(p)};
}
/** Compare independently calculated totals and a normalized, fictional provider
 * line observation. A match is a diagnostic only, never evidence of payment.
 * No provider adapter is assumed to produce this shape yet. */
export function compareTaxParity(amounts:Amounts,calculator:Totals&{previewOnly:true},observed:Evidence){
 // Revalidate the immutable amount arithmetic rather than trust mutable input.
 // Fixed synthetic identifiers are only used for the pure arithmetic validator.
 const a=v2PaymentQuote("55555555-5555-4555-8555-555555555555",amounts,1800000000,1800002100).amounts;
 if(a.policy.mode!=="configured"||a.policy.rateBasisPoints<=0||a.taxCents<=0)fail();
 const totals={subtotalCents:a.subtotalCents,taxableCents:a.taxableCents,taxCents:a.taxCents,totalCents:a.totalCents};
 if(!calculator||calculator.previewOnly!==true||!(Object.keys(totals) as (keyof Totals)[]).every(key=>calculator[key]===totals[key]))return {matched:false,reason:"calculator_mismatch"} as const;
 const expected=a.lines.filter(l=>l.cents>0).map(l=>({reference:l.id,subtotalCents:l.cents,taxCents:l.taxable?round(l.cents,a.policy.rateBasisPoints):0,totalCents:l.cents+(l.taxable?round(l.cents,a.policy.rateBasisPoints):0)}));
 // Aggregate rounding can leave a penny to allocate. Do not invent a provider
 // allocation rule: defer when the expected per-line amounts do not sum exactly.
 if(expected.reduce((n,l)=>n+l.taxCents,0)!==a.taxCents)return {matched:false,reason:"rounding_allocation_unverified"} as const;
 if(!observed||observed.environment!=="fictional_tax_parity"||observed.currency!=="usd"||observed.livemode!==false||observed.complete!==true||observed.discountCents!==0||observed.shippingCents!==0||observed.subtotalCents!==a.subtotalCents||observed.taxCents!==a.taxCents||observed.totalCents!==a.totalCents)return {matched:false,reason:"provider_totals_mismatch"} as const;
 if(!Array.isArray(observed.lines)||observed.lines.length!==expected.length)return {matched:false,reason:"provider_lines_mismatch"} as const;
 const byReference=new Map<string,Line>();
 for(const l of observed.lines){
  if(!l||typeof l.reference!=="string"||byReference.has(l.reference))return {matched:false,reason:"provider_lines_mismatch"} as const;
  byReference.set(l.reference,l);
 }
 if(!expected.every(l=>{const o=byReference.get(l.reference);return o&&o.subtotalCents===l.subtotalCents&&o.taxCents===l.taxCents&&o.totalCents===l.totalCents;}))return {matched:false,reason:"provider_lines_mismatch"} as const;
 return {matched:true,reason:"fictional_calculation_match"} as const;
}

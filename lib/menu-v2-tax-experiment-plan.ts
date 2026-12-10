// PAY-07 offline experiment planning only. Not Stripe request parameters.
// Never creates a session, chooses actual tax policy, or authorizes payment.
import {v2PaymentQuote,type Amounts} from "./menu-v2-payment-contract.ts";
import {compareTaxParity} from "./menu-v2-tax-parity.ts";
type Calculator=Parameters<typeof compareTaxParity>[1];
const invalid=():never=>{throw Error("PH_TAX_EXPERIMENT_PLAN_INVALID");};
const kinds=new Set(["potato","topping","container","combo","side","drink"]);
/** Prepare expected evidence before creating any provider objects.
 * A planned line is a diagnostic expectation, not a Stripe price binding. */
export function planFictionalTaxExperiment(experimentId:string,amounts:Amounts,calculator:Calculator){
 const a=v2PaymentQuote(experimentId,amounts,1800000000,1800002100).amounts;
 if(a.policy.mode!=="configured"||a.policy.rateBasisPoints<=0||a.taxCents<=0||typeof a.version!=="string"||!a.version.trim()||a.version.length>200||a.lines.length>200)return invalid();
 if(a.lines.some(l=>!kinds.has(l.kind)||typeof l.id!=="string"||!l.id.trim()||l.id.length>120||typeof l.key!=="string"||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(l.key)))return invalid();
 const lines=a.lines.filter(l=>l.cents>0).map(l=>{
  const taxCents=l.taxable?Number((BigInt(l.cents)*BigInt(a.policy.rateBasisPoints)+5000n)/10000n):0;
  return {reference:l.id,kind:l.kind,taxable:l.taxable,subtotalCents:l.cents,taxCents,totalCents:l.cents+taxCents};
 });
 if(lines.length<1||lines.length>100||!lines.some(l=>l.taxable)||!lines.some(l=>!l.taxable))return invalid();
 const expected={environment:"fictional_tax_parity" as const,currency:"usd" as const,livemode:false as const,complete:true,subtotalCents:a.subtotalCents,taxCents:a.taxCents,totalCents:a.totalCents,discountCents:0,shippingCents:0,lines:lines.map(l=>({reference:l.reference,subtotalCents:l.subtotalCents,taxCents:l.taxCents,totalCents:l.totalCents}))};
 const parity=compareTaxParity(a,calculator,expected);
 if(!parity.matched)return {previewOnly:true as const,ready:false as const,reason:parity.reason};
 return {previewOnly:true as const,ready:true as const,environment:"fictional_tax_parity" as const,experimentId,version:a.version,policy:{...a.policy},totals:{subtotalCents:a.subtotalCents,taxableCents:a.taxableCents,taxCents:a.taxCents,totalCents:a.totalCents},lines,omittedZeroChargeReferences:a.lines.filter(l=>l.cents===0).map(l=>l.id),limits:{positiveLines:100,quantityPerLine:1,paymentAllowed:false,customerOrderAllowed:false,providerExecutionAuthorized:false}};
}

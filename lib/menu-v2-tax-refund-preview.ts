// PAY-07 offline refund accounting candidate. Whole original charge lines only.
// No refund authorization, Stripe calls, ledger write, stock release or tax filing.
// A provider refund's gross amount alone cannot establish its tax allocation.
import {compareTaxParity} from "./menu-v2-tax-parity.ts";
type Amounts=Parameters<typeof compareTaxParity>[0];
type Calculator=Parameters<typeof compareTaxParity>[1];
type Observation=Parameters<typeof compareTaxParity>[2];
type Allocation={reference:string;subtotalCents:number;taxCents:number;totalCents:number};
type Entry={requestId:string;providerRefundId:string;state:"pending"|"succeeded"|"failed"|"canceled";lines:Allocation[];amountCents:number};
const identifier=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const invalid=():never=>{throw Error("PH_TAX_REFUND_PREVIEW_INVALID");};
const sum=(lines:Allocation[])=>lines.reduce((a,l)=>({subtotalCents:a.subtotalCents+l.subtotalCents,taxCents:a.taxCents+l.taxCents,totalCents:a.totalCents+l.totalCents}),{subtotalCents:0,taxCents:0,totalCents:0});
/** Use frozen, reconciled original line amounts, never today's price or rate.
 * Pending refunds reserve the same capacity as successful refunds.
 * Failed/canceled entries do not consume capacity, but retain unique identities.
 * Whole charge lines avoid inventing a prorating/rounding or bundle tax policy. */
export function previewTaxRefund(amounts:Amounts,calculator:Calculator,observation:Observation,history:Entry[],request:{requestId:string;references:string[]}){
 if(!compareTaxParity(amounts,calculator,observation).matched)return invalid();
 if(!Array.isArray(history)||history.length>1000||!request||!identifier(request.requestId)||!Array.isArray(request.references)||request.references.length<1||request.references.length>100)return invalid();
 const original=new Map(observation.lines.map(l=>[l.reference,l]));
 const occupied=new Set<string>(),requestIds=new Set<string>(),providerIds=new Set<string>();
 const succeeded:Allocation[]=[],pending:Allocation[]=[];
 for(const entry of history){
  if(!entry||!identifier(entry.requestId)||!identifier(entry.providerRefundId)||!entry.providerRefundId.startsWith("re_")||requestIds.has(entry.requestId)||providerIds.has(entry.providerRefundId)||!["pending","succeeded","failed","canceled"].includes(entry.state)||!Array.isArray(entry.lines)||entry.lines.length<1||entry.lines.length>100)return invalid();
  requestIds.add(entry.requestId);providerIds.add(entry.providerRefundId);
  const seen=new Set<string>();
  for(const l of entry.lines){
   if(!l||typeof l.reference!=="string"||seen.has(l.reference))return invalid();
   const frozen=original.get(l.reference);
   if(!frozen||l.subtotalCents!==frozen.subtotalCents||l.taxCents!==frozen.taxCents||l.totalCents!==frozen.totalCents)return invalid();
   seen.add(l.reference);
   if(entry.state==="pending"||entry.state==="succeeded"){
    if(occupied.has(l.reference))return invalid();
    occupied.add(l.reference);
    (entry.state==="succeeded"?succeeded:pending).push(frozen);
   }
  }
  if(entry.amountCents!==sum(entry.lines).totalCents)return invalid();
 }
 if(requestIds.has(request.requestId))return invalid();
 const selected:Allocation[]=[],seen=new Set<string>();
 for(const reference of request.references){
  if(typeof reference!=="string"||seen.has(reference)||occupied.has(reference))return invalid();
  const frozen=original.get(reference);
  if(!frozen)return invalid();
  seen.add(reference);selected.push({...frozen});
 }
 const proposed=sum(selected),refunded=sum(succeeded),reserved=sum(pending);
 const remaining=sum(observation.lines.filter(l=>!occupied.has(l.reference)&&!seen.has(l.reference)));
 if(proposed.totalCents+refunded.totalCents+reserved.totalCents+remaining.totalCents!==amounts.totalCents||proposed.taxCents+refunded.taxCents+reserved.taxCents+remaining.taxCents!==amounts.taxCents)return invalid();
 return {previewOnly:true as const,requestId:request.requestId,lines:selected,proposed,refunded,reserved,remaining,fullOriginalRefund:proposed.totalCents===amounts.totalCents};
}

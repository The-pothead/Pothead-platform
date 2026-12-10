// PAY-07 fictional manual-rate evidence contract. Not a provider adapter.
// No raw provider response is assumed to prove per-line rate assignment.
import {planFictionalTaxExperiment} from "./menu-v2-tax-experiment-plan.ts";
import {verifyFictionalTaxManifest} from "./menu-v2-tax-manifest.ts";
type Args=Parameters<typeof verifyFictionalTaxManifest>;
type RateAssignment={reference:string;rateIds:string[]};
const invalid=():never=>{throw Error("PH_TAX_RATE_EVIDENCE_INVALID");};
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const token=(v:unknown,prefix:string):v is string=>typeof v==="string"&&v.length>prefix.length&&v.length<=200&&v.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(v);
/** expectedRateId is independently retained by the trusted controller.
 * assignments are normalized fictional evidence, NOT a claimed Stripe shape.
 * The adapter that obtains authoritative assignment provenance is still missing. */
export function verifyFictionalManualRateEvidence(amounts:Args[0],calculator:Args[1],input:Args[2],expectedDigest:string,expectedRateId:string,rate:unknown,assignments:RateAssignment[]){
 const plan=planFictionalTaxExperiment(input.experimentId,amounts,calculator);
 if(!plan.ready||!token(expectedRateId,"txr_")||!object(rate))return invalid();
 if(rate.object!=="tax_rate"||rate.id!==expectedRateId||rate.active!==true||rate.livemode!==false||rate.inclusive!==false||rate.percentage!==plan.policy.rateBasisPoints/100)return invalid();
 // Explicitly reject automatic/flat rate evidence. Manual rates may omit rate_type.
 if((rate.rate_type!==undefined&&rate.rate_type!==null)||(rate.flat_amount!==undefined&&rate.flat_amount!==null))return invalid();
 const meta=rate.metadata;
 if(!object(meta)||meta.environment!=="fictional_tax_parity"||meta.experiment_id!==input.experimentId)return invalid();
 if(!Array.isArray(assignments)||assignments.length!==plan.lines.length)return invalid();
 const seen=new Set<string>(),expected=new Map(plan.lines.map(l=>[l.reference,l.taxable]));
 for(const row of assignments){
  if(!row||typeof row.reference!=="string"||seen.has(row.reference)||!expected.has(row.reference)||!Array.isArray(row.rateIds))return invalid();
  if(expected.get(row.reference)?row.rateIds.length!==1||row.rateIds[0]!==expectedRateId:row.rateIds.length!==0)return invalid();
  seen.add(row.reference);
 }
 const result=verifyFictionalTaxManifest(amounts,calculator,input,expectedDigest);
 return {...result,rateId:expectedRateId,rateBasisPoints:plan.policy.rateBasisPoints,assignmentEvidence:"fictional_normalized_only" as const,providerExecutionAuthorized:false as const};
}

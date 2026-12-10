// PAY-07 offline integration of projected read evidence and retained expectations.
// No provider calls, filesystem writes, payment permission or claim of provenance.
import {createHash} from "node:crypto";
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import {SANDBOX_ACCOUNT_ID} from "./commerce-transport.ts";
import {verifyFictionalManualRateEvidence} from "./menu-v2-tax-manual-rate-evidence.ts";
import type {readTaxSandboxEvidence} from "./menu-v2-tax-sandbox-read.ts";
type Args=Parameters<typeof verifyFictionalManualRateEvidence>;
type Read=Awaited<ReturnType<typeof readTaxSandboxEvidence>>;
type Identity=Pick<Args[2],"experimentId"|"sessionId"|"bindings">;
const invalid=():never=>{throw Error("PH_TAX_INTEGRATED_EVIDENCE_INVALID");};
const token=(v:unknown,p:string):v is string=>typeof v==="string"&&v.length>p.length&&v.length<=200&&v.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(v);
const cents=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=99999999;
/** Expected identity, rate ID and digest must be retained independently of the
 * observed response. Rate assignments are extracted from expanded tax objects,
 * never inferred from local flags or nonzero tax amounts. */
export function integrateOfflineTaxEvidence(amounts:Args[0],calculator:Args[1],identity:Identity,expectedDigest:string,expectedRateId:string,read:Read){
 try{
  if(!read||read.readOnly!==true||read.providerExecutionAuthorized!==false||read.accountId!==SANDBOX_ACCOUNT_ID||read.apiVersion!==STRIPE_API_VERSION||!Array.isArray(read.requests)||read.requests.length!==4)return invalid();
  const ops=["account","session","rate","lines"],ids=new Set<string>();
  const requests=read.requests.map((r,i)=>{
   if(!r||r.operation!==ops[i]||r.apiVersion!==STRIPE_API_VERSION||!token(r.requestId,"req_")||ids.has(r.requestId))return invalid();
   ids.add(r.requestId);return {operation:r.operation,requestId:r.requestId,apiVersion:r.apiVersion};
  });
  if(!Array.isArray(identity.bindings)||!Array.isArray(read.page?.data)||read.page.data.length!==identity.bindings.length)return invalid();
  const bindings=new Map(identity.bindings.map(b=>[b.priceId,b.reference]));
  const assignments=read.page.data.map(row=>{
   const priceId=row.price?.id;
   if(typeof priceId!=="string"||!bindings.has(priceId)||!cents(row.amount_tax)||!Array.isArray(row.taxes)||row.taxes.length>1)return invalid();
   let sum=0;
   const rateIds=row.taxes.map(t=>{
    if(!t||!cents(t.amount)||t.rate?.id!==expectedRateId||t.rate.object!=="tax_rate"||t.rate.livemode!==false)return invalid();
    sum+=t.amount;return expectedRateId;
   });
   if(sum!==row.amount_tax)return invalid();
   return {reference:bindings.get(priceId)!,rateIds};
  });
  const checked=verifyFictionalManualRateEvidence(amounts,calculator,{...identity,session:read.session,page:read.page},expectedDigest,expectedRateId,read.rate,assignments);
  if(!checked.parity.matched)return invalid();
  // Only validated, explicitly selected facts; no raw provider response or URL.
  const byRef=new Map(assignments.map(a=>[a.reference,a.rateIds]));
  const observation=checked.observation;
  const report={version:1,classification:"offline_candidate_only",previewOnly:true,providerExecutionAuthorized:false,experimentId:identity.experimentId,sessionId:identity.sessionId,accountId:SANDBOX_ACCOUNT_ID,apiVersion:STRIPE_API_VERSION,manifestDigest:expectedDigest,rateId:checked.rateId,rateBasisPoints:checked.rateBasisPoints,requests,totals:{subtotalCents:observation.subtotalCents,taxCents:observation.taxCents,totalCents:observation.totalCents},lines:amounts.lines.filter(l=>l.cents>0).map(l=>{
   const o=observation.lines.find(x=>x.reference===l.id);
   if(!o)return invalid();
   return {reference:o.reference,subtotalCents:o.subtotalCents,taxCents:o.taxCents,totalCents:o.totalCents,rateIds:byRef.get(l.id)!};
  })};
  const evidenceDigest=createHash("sha256").update(JSON.stringify(report),"utf8").digest("hex");
  return {report,evidenceDigest};
 }catch{return invalid();}
}

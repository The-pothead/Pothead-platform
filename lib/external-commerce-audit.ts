// PH-034A: read-only sandbox audit candidate. No checkout, refund, order or stock writes.
// Only a verified sandbox account and trusted local payment-intent snapshot may be used.
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import {verifySandboxAccount} from "./commerce-transport.ts";
import type {RefundQuote} from "./stripe-refund-test.ts";
import type {StripeTestConfig} from "./stripe-test.ts";

const intent=/^pi_[A-Za-z0-9]{1,197}$/;
const refund=/^re_[A-Za-z0-9]{1,197}$/;
const dispute=/^dp_[A-Za-z0-9]{1,197}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const refundStates=new Set(["pending","requires_action","succeeded","failed","canceled"]);
const disputeStates=new Set(["warning_needs_response","warning_under_review","warning_closed","needs_response","under_review","won","lost","prevented"]);
type LocalRefund={id:string;requestId:string;amountCents:number;state:string};
export type AuditQuote={paymentIntent:string;grossCents:number;refunds:readonly LocalRefund[]};
type Fact={id:string;amount:number;status:string;requestId:string|null;environment:string|null};
type Issue={kind:"external_refund"|"refund_mismatch"|"missing_refund"|"dispute"|"refund_total_exceeds_gross";id:string;amountCents:number;status:string};
export type AuditResult={paymentIntent:string;grossCents:number;stripeSucceededRefundCents:number;localSucceededRefundCents:number;issues:Issue[];decision:"matched"|"review"};
const cents=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0&&n<=4000000;
function validate(q:AuditQuote){
 if(!intent.test(q.paymentIntent)||!cents(q.grossCents)||!Array.isArray(q.refunds)||q.refunds.length>300)throw Error("PH_EXTERNAL_AUDIT_INVALID_LOCAL");
 const ids=new Set<string>(),requests=new Set<string>();let succeeded=0;
 for(const r of q.refunds){
  if(!refund.test(r.id)||!uuid.test(r.requestId)||!cents(r.amountCents)||!refundStates.has(r.state)||ids.has(r.id)||requests.has(r.requestId))throw Error("PH_EXTERNAL_AUDIT_INVALID_LOCAL");
  ids.add(r.id);requests.add(r.requestId);if(r.state==="succeeded")succeeded+=r.amountCents;
 }
 if(succeeded>q.grossCents)throw Error("PH_EXTERNAL_AUDIT_INVALID_LOCAL");
}
async function list(c:StripeTestConfig,q:AuditQuote,kind:"refunds"|"disputes",send:typeof fetch):Promise<Fact[]>{
 const seen=new Set<string>(),facts:Fact[]=[];let cursor:string|undefined;
 for(let page=0;page<3;page++){
  const params=new URLSearchParams({payment_intent:q.paymentIntent,limit:"100"});if(cursor)params.set("starting_after",cursor);
  const r=await send("https://api.stripe.com/v1/"+kind+"?"+params,{method:"GET",headers:{Authorization:"Bearer "+c.secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_EXTERNAL_AUDIT_UNAVAILABLE");
  const b=await r.json();
  if(b?.object!=="list"||!Array.isArray(b.data)||b.data.length>100||typeof b.has_more!=="boolean"||(b.has_more&&b.data.length===0))throw Error("PH_EXTERNAL_AUDIT_INVALID_LIST");
  const pattern=kind==="refunds"?refund:dispute,states=kind==="refunds"?refundStates:disputeStates;
  for(const f of b.data){
   if(!f||f.object!==(kind==="refunds"?"refund":"dispute")||typeof f.id!=="string"||!pattern.test(f.id)||seen.has(f.id)||f.livemode===true||f.payment_intent!==q.paymentIntent||f.currency!=="usd"||!cents(f.amount)||!states.has(f.status))throw Error("PH_EXTERNAL_AUDIT_INVALID_FACT");
   seen.add(f.id);
   facts.push({id:f.id,amount:f.amount,status:f.status,requestId:typeof f.metadata?.refund_request_id==="string"&&uuid.test(f.metadata.refund_request_id)?f.metadata.refund_request_id:null,environment:f.metadata?.environment==="pothead-test"?"pothead-test":null});
  }
  if(!b.has_more)return facts;
  cursor=b.data[b.data.length-1].id;
 }
 // A truncated result must never be reported as a successful audit.
 throw Error("PH_EXTERNAL_AUDIT_INCOMPLETE");
}
export async function auditExternalCommerce(c:StripeTestConfig,q:AuditQuote,send:typeof fetch=fetch):Promise<AuditResult>{
 validate(q);
 if(!await verifySandboxAccount(c,send))throw Error("PH_EXTERNAL_AUDIT_SANDBOX_REQUIRED");
 const [refunds,disputes]=await Promise.all([list(c,q,"refunds",send),list(c,q,"disputes",send)]);
 return compare(q,refunds,disputes);
}
function compare(q:AuditQuote,refunds:Fact[],disputes:Fact[]):AuditResult{
 const local=new Map(q.refunds.map(r=>[r.id,r])),seen=new Set<string>(),issues:Issue[]=[];
 let stripeSucceededRefundCents=0,localSucceededRefundCents=0;
 for(const f of refunds){
  seen.add(f.id);if(f.status==="succeeded")stripeSucceededRefundCents+=f.amount;
  const match=local.get(f.id);
  if(!match)issues.push({kind:"external_refund",id:f.id,amountCents:f.amount,status:f.status});
  else if(match.amountCents!==f.amount||match.state!==f.status||match.requestId!==f.requestId||f.environment!=="pothead-test")issues.push({kind:"refund_mismatch",id:f.id,amountCents:f.amount,status:f.status});
 }
 for(const r of q.refunds){
  if(r.state==="succeeded")localSucceededRefundCents+=r.amountCents;
  if(!seen.has(r.id))issues.push({kind:"missing_refund",id:r.id,amountCents:r.amountCents,status:r.state});
 }
 for(const d of disputes)issues.push({kind:"dispute",id:d.id,amountCents:d.amount,status:d.status});
 if(stripeSucceededRefundCents>q.grossCents)issues.push({kind:"refund_total_exceeds_gross",id:q.paymentIntent,amountCents:stripeSucceededRefundCents,status:"review"});
 return {paymentIntent:q.paymentIntent,grossCents:q.grossCents,stripeSucceededRefundCents,localSucceededRefundCents,issues,decision:issues.length?"review":"matched"};
}

// Pre-submit check is intentionally stricter than a periodic audit.
// A matching lost-response refund is a retrieval candidate, never a new POST.
export type RefundPreflight={decision:"submit"|"recover"|"review";refundId?:string};
export async function preflightRefund(c:StripeTestConfig,q:RefundQuote,audit:AuditQuote,send:typeof fetch=fetch):Promise<RefundPreflight>{
 validate(audit);
 if(q.state!=="submitting"||q.refundId!==null||!uuid.test(q.requestId)||q.paymentIntent!==audit.paymentIntent||q.currency!=="usd"||!cents(q.amountCents)||audit.refunds.some(r=>r.requestId===q.requestId))throw Error("PH_REFUND_PREFLIGHT_INVALID");
 if(!await verifySandboxAccount(c,send))throw Error("PH_EXTERNAL_AUDIT_SANDBOX_REQUIRED");
 const [refunds,disputes]=await Promise.all([list(c,audit,"refunds",send),list(c,audit,"disputes",send)]);
 const candidates=refunds.filter(r=>r.requestId===q.requestId);
 if(candidates.length>1)return {decision:"review"};
 const candidate=candidates[0];
 if(candidate&&(candidate.environment!=="pothead-test"||candidate.amount!==q.amountCents||audit.refunds.some(r=>r.id===candidate.id)))return {decision:"review"};
 const result=compare(audit,refunds.filter(r=>r!==candidate),disputes);
 if(result.decision!=="matched"||result.stripeSucceededRefundCents+q.amountCents>audit.grossCents||refunds.some(r=>r!==candidate&&["pending","requires_action"].includes(r.status)))return {decision:"review"};
 return candidate?{decision:"recover",refundId:candidate.id}:{decision:"submit"};
}

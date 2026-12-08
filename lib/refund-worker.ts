// PH-034D: guarded sandbox refunds with persistent job leases.
import {submitTestRefund,retrieveTestRefund,type RefundQuote,type RefundFacts} from "./stripe-refund-test.ts";
import {preflightRefund,type AuditQuote} from "./external-commerce-audit.ts";
import type {StripeTestConfig} from "./stripe-test.ts";
export type RefundPreflightContext={blocked:boolean;audit:AuditQuote;quote:RefundQuote};
export type RefundJob={requestId:string;lease:string;quote:RefundQuote;preflight?:RefundPreflightContext};
export type RefundJobStore={schedule:(limit:number)=>Promise<number>;claim:()=>Promise<RefundJob|null>;finish:(job:RefundJob,facts:RefundFacts)=>Promise<{state:string;code:string}>;fail:(job:RefundJob)=>Promise<string>;authorizeSubmit:(job:RefundJob)=>Promise<boolean>;review:(job:RefundJob)=>Promise<{state:string;code:string}>};
export async function runRefundBatch(config:StripeTestConfig|null,store:RefundJobStore,now:()=>number=()=>Math.floor(Date.now()/1000),submit=submitTestRefund,retrieve=retrieveTestRefund,preflight=preflightRefund){
 if(!config||!/^sk_test_[A-Za-z0-9]+$/.test(config.secret))throw Error("PH_STRIPE_DISABLED");
 const scheduled=await store.schedule(100);
 const job=await store.claim();
 if(!job)return {scheduled,processed:0,state:"idle"};
 try{
  const q=job.quote;
  if(q.requestId!==job.requestId)throw Error("PH_REFUND_REVIEW");
  let facts:RefundFacts;
  if(q.refundId)facts=await retrieve(config,q,q.refundId);
  else if(q.state==="submitting"){
   const c=job.preflight;
   if(!c||typeof c.blocked!=="boolean"||!c.audit||!c.quote||Object.keys(q).some(k=>q[k as keyof RefundQuote]!==c.quote[k as keyof RefundQuote]))throw Error("PH_REFUND_PREFLIGHT_REQUIRED");
   const decision=c.blocked?{decision:"review" as const}:await preflight(config,q,c.audit);
   if(decision.decision==="review"){
    const r=await store.review(job);return {scheduled,processed:1,state:r.state,code:r.code};
   }
   if(decision.decision==="recover"&&decision.refundId)facts=await retrieve(config,q,decision.refundId);
   else if(decision.decision==="submit"){
    // Recheck local facts and the live lease immediately before the Stripe POST.
    if(!await store.authorizeSubmit(job))throw Error("PH_REFUND_PREFLIGHT_STALE");
    facts=await submit(config,q,now());
   }else throw Error("PH_REFUND_PREFLIGHT_INVALID");
  }else throw Error("PH_REFUND_REVIEW");
  const result=await store.finish(job,facts);
  return {scheduled,processed:1,state:result.state,code:result.code};
 }catch{
  // A lost response may already have committed. A stale lease cannot requeue it.
  let state="uncertain";
  try{state=await store.fail(job);}catch{/* recover by lease expiry */}
  return {scheduled,processed:1,state,code:"retryable_failure"};
 }
}

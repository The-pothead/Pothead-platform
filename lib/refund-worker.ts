// PH-033C: server-only refund processing with persistent job leases.
import {submitTestRefund,retrieveTestRefund,type RefundQuote,type RefundFacts} from "./stripe-refund-test.ts";
import type {StripeTestConfig} from "./stripe-test.ts";
export type RefundJob={requestId:string;lease:string;quote:RefundQuote};
export type RefundJobStore={schedule:(limit:number)=>Promise<number>;claim:()=>Promise<RefundJob|null>;finish:(job:RefundJob,facts:RefundFacts)=>Promise<{state:string;code:string}>;fail:(job:RefundJob)=>Promise<string>};
export async function runRefundBatch(config:StripeTestConfig|null,store:RefundJobStore,now:()=>number=()=>Math.floor(Date.now()/1000),submit=submitTestRefund,retrieve=retrieveTestRefund){
 if(!config||!/^sk_test_[A-Za-z0-9]+$/.test(config.secret))throw Error("PH_STRIPE_DISABLED");
 const scheduled=await store.schedule(100);
 const job=await store.claim();
 if(!job)return {scheduled,processed:0,state:"idle"};
 try{
  const q=job.quote;
  if(q.requestId!==job.requestId)throw Error("PH_REFUND_REVIEW");
  let facts:RefundFacts;
  if(q.refundId)facts=await retrieve(config,q,q.refundId);
  else if(q.state==="submitting")facts=await submit(config,q,now());
  else throw Error("PH_REFUND_REVIEW");
  const result=await store.finish(job,facts);
  return {scheduled,processed:1,state:result.state,code:result.code};
 }catch{
  // A lost finish response may already be committed. A stale lease cannot
  // requeue or mutate it; future polls are based on persisted state.
  let state="uncertain";
  try{state=await store.fail(job);}catch{/* recover by lease expiry */}
  return {scheduled,processed:1,state,code:"retryable_failure"};
 }
}

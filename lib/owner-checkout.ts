// Owner-only test checkout; no public guest capability yet.
import type {TestQuote} from "./payment-contract.ts";
import {createTestSession,resumeTestSession,type StripeTestConfig} from "./stripe-test.ts";
export type HoldQuote=TestQuote&{state:"held"|"released"|"converted";phase:"unstarted"|"creating"|"attached";sessionId:string|null};
export type CheckoutInput={drop:string;slot:string;key:string;lines:{menu_id:string;quantity:number;quoted_price_cents:number}[]};
export type CheckoutStore={reserve:(input:CheckoutInput)=>Promise<HoldQuote>;begin:(id:string)=>Promise<HoldQuote>;attach:(id:string,session:string)=>Promise<HoldQuote>};
export async function ownerTestCheckout(c:StripeTestConfig,input:CheckoutInput,store:CheckoutStore,now:()=>number=()=>Math.floor(Date.now()/1000),create=createTestSession,resume=resumeTestSession){
 let q=await store.reserve(input);
 if(q.reservationId!==input.key)throw Error("PH_CHECKOUT_REVIEW");
 if(q.state!=="held")return {reservationId:q.reservationId,state:q.state,url:null};
 if(q.phase==="attached"){
  if(!q.sessionId)throw Error("PH_CHECKOUT_REVIEW");
  const s=await resume(c,q,q.sessionId);
  return {reservationId:q.reservationId,state:"held",url:s.url};
 }
 q=await store.begin(q.reservationId);
 if(q.reservationId!==input.key||q.state!=="held"||q.phase!=="creating"||q.sessionId!==null)throw Error("PH_CHECKOUT_REVIEW");
 const s=await create(c,q,now());
 const attached=await store.attach(q.reservationId,s.sessionId);
 if(attached.reservationId!==q.reservationId||attached.state!=="held"||attached.phase!=="attached"||attached.sessionId!==s.sessionId)throw Error("PH_CHECKOUT_REVIEW");
 return {reservationId:q.reservationId,state:"held",url:s.url};
}

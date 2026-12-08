// Protected preview return confirmation. A redirect never proves payment.
import type {SessionFacts} from "./payment-contract.ts";
import {retrieveTestSession,type StripeTestConfig} from "./stripe-test.ts";
export type Receipt={orderId:string;status:string;quantity:number;subtotalCents:number;refundedCents?:number;netPaidCents?:number;pendingRefundCents?:number;drop:string;pickupStartsAt:string;pickupEndsAt:string;lines:{name:string;quantity:number;unitCents:number}[]};
export type StatusSnapshot={reservationId:string;state:string;phase:string;sessionId:string|null;receipt:Receipt|null;decision:string|null};
export type StatusStore=(hold:string,facts:SessionFacts|null)=>Promise<StatusSnapshot|null>;
export async function confirmCheckout(c:StripeTestConfig,hold:string,store:StatusStore,retrieve=retrieveTestSession){
 let q=await store(hold,null);
 if(!q||q.reservationId!==hold)throw Error("PH_CHECKOUT_NOT_FOUND");
 if(q.state==="held"&&q.phase==="attached"&&q.sessionId){
  const facts=await retrieve(c,q.sessionId);
  if(facts.id!==q.sessionId||facts.client_reference_id!==hold||facts.metadata?.reservation_id!==hold||facts.metadata?.environment!=="pothead-test"||facts.livemode!==false)throw Error("PH_CHECKOUT_REVIEW");
  // Only terminal observations are applied here; open sessions remain held.
  if(facts.status==="complete"||facts.status==="expired"){
   q=await store(hold,facts);
   if(!q||q.reservationId!==hold)throw Error("PH_CHECKOUT_REVIEW");
  }
 }
 return {reservationId:hold,state:q.state,phase:q.phase,receipt:q.state==="converted"?q.receipt:null,review:q.decision==="manual_review"};
}

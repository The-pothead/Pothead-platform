// PH-052B: dedicated preview customer ingress, independent of Vercel protection.
import {customerHeartbeat} from "./customer-recovery-heartbeat.ts";
import {boundedRaw,verifySandboxAccount,verifySandboxDatabase,workerAuthorized} from "./commerce-transport.ts";
import {acceptCustomerWebhook,customerRecoveryStore,customerRecoveryBatch,customerRecoveryTickBudget} from "./customer-payment-recovery.ts";
import {customerSettlementWorker} from "./customer-payment-orchestration.ts";
import {retrieveCustomerTestEvidence} from "./customer-stripe-test.ts";
import {customerRefundStore,runCustomerRefundBatch} from "./customer-refund-worker.ts";
const preview="https://yozgttytfcfornpsxcie.supabase.co";
type Env=Record<string,string|undefined>;
export function customerEdgeConfig(env:Env){
 if(env.SUPABASE_URL!==preview)return null;
 let key:unknown;try{key=JSON.parse(env.SUPABASE_SECRET_KEYS??"{}").default;}catch{return null;}
 const secret=env.POTHEAD_STRIPE_SECRET_KEY,signing=env.POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET,worker=env.POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET;
 if(typeof key!=="string"||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!secret||!/^sk_test_[A-Za-z0-9]+$/.test(secret)||!signing||!/^whsec_[A-Za-z0-9]+$/.test(signing)||!worker||! /^[a-f0-9]{64}$/.test(worker))return null;
 return {key,secret,signing,worker,enabled:env.POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED==="true",allowRefund:env.POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED==="true",heartbeatEnabled:env.POTHEAD_MENU_V2_CUSTOMER_HEARTBEAT_ENABLED==="true",boundedBatch:env.POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED==="true"};
}
const reply=(status:number,body?:unknown)=>body===undefined?new Response(null,{status,headers:{"Cache-Control":"no-store"}}):Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function customerEdge(req:Request,env:Env,send:typeof fetch=fetch,now=()=>Math.floor(Date.now()/1000),monotonic=()=>performance.now()){
 const startedAt=monotonic();
 if(req.method!=="POST")return reply(405);
 const c=customerEdgeConfig(env);if(!c)return reply(503);
 const signature=req.headers.get("stripe-signature"),auth=req.headers.get("authorization");
 if(signature!==null){
  if(auth!==null)return reply(400);
  if(!c.enabled)return reply(503);
  const raw=await boundedRaw(req);if(!raw)return reply(400);
  return reply(await acceptCustomerWebhook(c.signing,raw,signature,now(),customerRecoveryStore(c.key,send)));
 }
 if(!workerAuthorized(auth,c.worker))return reply(401);
 const raw=await boundedRaw(req,128);if(!raw)return reply(400);
 let action:unknown;try{const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==1) return reply(400);action=b.action;}catch{return reply(400);}
 if(action!=="probe"&&action!=="tick")return reply(400);
 const heartbeat=action==="tick"&&c.enabled&&c.heartbeatEnabled?customerHeartbeat(c.key,send):null;
 const ticket=heartbeat?await heartbeat.start():null;
 async function tickReply(ok:boolean,body?:unknown){if(heartbeat)await heartbeat.finish(ticket,ok);return reply(ok?200:503,body);}
 try{
  const stripeVerified=await verifySandboxAccount({secret:c.secret},send);
  if(action==="probe"){
   const databaseVerified=await verifySandboxDatabase(c.key,send);
   return reply(stripeVerified&&databaseVerified?200:503,{ok:stripeVerified&&databaseVerified,stripeVerified,databaseVerified,edgeEnabled:c.enabled,refundSubmissionEnabled:c.allowRefund});
  }
  if(!c.enabled||!stripeVerified)return tickReply(false);
  // Default remains one payment job; optional bounded candidate can admit a second.
  // Refunds retain their independent one-job path and original transport.
  const budget=c.boundedBatch?customerRecoveryTickBudget(send,startedAt,monotonic):null;
  const paymentSend=budget?.send??send;
  const result=await Promise.allSettled([
   customerRecoveryBatch(customerRecoveryStore(c.key,paymentSend),id=>customerSettlementWorker(c.key,id,paymentSend)("read",null),{retrieve:(row,id)=>retrieveCustomerTestEvidence(c.secret,row,id,paymentSend)},budget?2:1,budget?.canClaim,budget?.canClaim),
   runCustomerRefundBatch(c.secret,c.allowRefund,customerRefundStore(c.key,send),send,now)
  ]);
  const payment=result[0].status==="fulfilled"?result[0].value:null,refund=result[1].status==="fulfilled"?result[1].value:null;
  const detail=refund?.result as {state?:unknown}|null|undefined;
  const state=refund?.state??(typeof detail?.state==="string"?detail.state:"unknown");
  const ok=!!payment&&payment.failed===0&&payment.reviews===0&&!!refund&&["idle","attached","succeeded"].includes(state);
  return tickReply(ok,{ok,payment,refund:refund?{processed:refund.processed,state}:null});
 }catch{return action==="tick"?tickReply(false):reply(503);}
}

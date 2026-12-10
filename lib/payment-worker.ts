// PH-031C: server-side candidate; no public endpoint or configured scheduler.
import {createHmac,timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";
import {stripeTestConfig,retrieveTestSession,type StripeTestConfig} from "./stripe-test.ts";
import type {SessionFacts} from "./payment-contract.ts";
const maxBody=256*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sessionPattern=/^cs_test_[A-Za-z0-9]{1,192}$/;
const eventPattern=/^evt_[A-Za-z0-9_-]{1,156}$/;
const allowed=new Set(["checkout.session.completed","checkout.session.expired","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed"]);
export type WebhookEvent={id:string;holdId:string;sessionId:string};
export type WebhookConfig={stripe:StripeTestConfig;signingSecret:string};
export function webhookConfig(env:Record<string,string|undefined>=process.env):WebhookConfig|null{
 const stripe=stripeTestConfig(env),signingSecret=env.POTHEAD_STRIPE_WEBHOOK_SECRET;
 return stripe&&env.POTHEAD_STRIPE_WEBHOOK_ENABLED==="true"&&signingSecret&&/^whsec_[A-Za-z0-9]+$/.test(signingSecret)?{stripe,signingSecret}:null;
}
export function verifyWebhook(raw:Uint8Array,header:string|null,secret:string,now:number,environment:"pothead-test"|"pothead-v2-customer-test"="pothead-test"):WebhookEvent|null{
 if(raw.byteLength===0||raw.byteLength>maxBody||!header||header.length>8192||!/^whsec_[A-Za-z0-9]+$/.test(secret)||!Number.isSafeInteger(now))throw Error("PH_WEBHOOK_INVALID");
 const fields=header.split(",").map(s=>s.trim());
 const times=fields.filter(s=>s.startsWith("t="));
 if(times.length!==1||!/^t=[0-9]{1,12}$/.test(times[0]))throw Error("PH_WEBHOOK_INVALID");
 const stamp=times[0].slice(2),seconds=Number(stamp);
 if(!Number.isSafeInteger(seconds)||Math.abs(now-seconds)>300)throw Error("PH_WEBHOOK_INVALID");
 const expected=createHmac("sha256",secret).update(stamp+".").update(raw).digest();
 let valid=false;
 for(const field of fields){if(/^v1=[a-fA-F0-9]{64}$/.test(field)){const match=timingSafeEqual(expected,Buffer.from(field.slice(3),"hex"));valid=valid||match;}}
 if(!valid)throw Error("PH_WEBHOOK_INVALID");
 let event;try{event=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{throw Error("PH_WEBHOOK_INVALID");}
 if(!event||event.object!=="event"||event.livemode!==false||typeof event.id!=="string"||!eventPattern.test(event.id)||typeof event.type!=="string"||event.account||event.context)throw Error("PH_WEBHOOK_INVALID");
 if(!allowed.has(event.type))return null;
 const s=event.data?.object;
 if(!s||s.object!=="checkout.session"||s.livemode!==false||typeof s.id!=="string"||!sessionPattern.test(s.id))throw Error("PH_WEBHOOK_INVALID");
 // Unrelated sandbox sessions are not Pothead events.
 if(s.metadata?.environment!==environment)return null;
 if(typeof s.metadata.reservation_id!=="string"||!uuid.test(s.metadata.reservation_id)||s.client_reference_id!==s.metadata.reservation_id)throw Error("PH_WEBHOOK_INVALID");
 return {id:event.id,holdId:s.metadata.reservation_id,sessionId:s.id};
}
export type PaymentJob={id:string;holdId:string;sessionId:string|null;kind:"webhook"|"poll"|"unsent"|"unknown_create";lease:string;attempt:number};
export type JobStore={
 enqueue:(event:WebhookEvent)=>Promise<string>;
 schedule:(limit:number)=>Promise<number>;
 claim:()=>Promise<PaymentJob|null>;
 finish:(job:PaymentJob,facts:SessionFacts|null)=>Promise<{state:string;code:string}>;
 fail:(job:PaymentJob)=>Promise<string>;
};
export async function acceptWebhook(config:WebhookConfig|null,raw:Uint8Array,header:string|null,now:number,store:Pick<JobStore,"enqueue">){
 if(!config)return {status:503};
 let event:WebhookEvent|null;
 try{event=verifyWebhook(raw,header,config.signingSecret,now);}catch{return {status:400};}
 if(!event)return {status:200};
 // Acknowledge only after durable enqueue, never after a best-effort write.
 try{await store.enqueue(event);return {status:200};}catch{return {status:503};}
}
export async function runRecoveryBatch(config:Pick<WebhookConfig,"stripe">|null,store:JobStore,maxJobs=5,retrieve=retrieveTestSession){
 if(!config)throw Error("PH_STRIPE_DISABLED");
 if(!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>10)throw Error("PH_INVALID_RECOVERY_LIMIT");
 const scheduled=await store.schedule(100);let completed=0,reviews=0,failed=0;
 for(let i=0;i<maxJobs;i++){
  const job=await store.claim();if(!job)break;
  try{
   let facts:SessionFacts|null=null;
   if(job.kind==="webhook"||job.kind==="poll"){
    if(!job.sessionId||!sessionPattern.test(job.sessionId))throw Error("PH_INVALID_PAYMENT_JOB");
    facts=await retrieve(config.stripe,job.sessionId);
   }
   const result=await store.finish(job,facts);
   if(result.state==="review")reviews++;else completed++;
  }catch{
   // An ambiguous finish may already have committed; fencing rejects old lease.
   // Never retry with a different event or force-release a hold.
   try{await store.fail(job);}catch{/* expired or completed lease: next scan owns recovery */}
   failed++;
  }
 }
 return {scheduled,completed,reviews,failed};
}

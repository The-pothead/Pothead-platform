import test from "node:test";
import assert from "node:assert/strict";
import {auditExternalCommerce} from "../lib/external-commerce-audit.ts";

const config={secret:"sk_test_FictionalOnly"};
const pi="pi_Fictional123";
const requestId="00000000-0000-4000-8000-000000000001";
const local={id:"re_Internal",requestId,amountCents:300,state:"succeeded"};
const quote={paymentIntent:pi,grossCents:1100,refunds:[local]};
const fact={id:"re_Internal",object:"refund",amount:300,currency:"usd",payment_intent:pi,status:"succeeded",metadata:{refund_request_id:requestId,environment:"pothead-test"}};
const external={...fact,id:"re_External",amount:200,metadata:{}};
const dispute={id:"dp_Test",object:"dispute",amount:1100,currency:"usd",payment_intent:pi,status:"needs_response",livemode:false};
function fake({refunds=[fact],disputes=[],account="acct_1UjDXh6fw1yRX0kQ",pages}={}){
 return async (input,init)=>{
  assert.equal(init.method,"GET");
  assert.equal(init.redirect,"error");
  const u=new URL(input);
  assert.equal(u.origin,"https://api.stripe.com");
  if(u.pathname==="/v1/account")return Response.json({object:"account",id:account});
  assert.equal(u.searchParams.get("payment_intent"),pi);
  if(u.pathname==="/v1/refunds"&&pages)return Response.json(pages(u.searchParams.get("starting_after")));
  return Response.json({object:"list",has_more:false,data:u.pathname==="/v1/refunds"?refunds:disputes});
 };
}
test("external audit matches exact known refund without changing commerce",async()=>{
 const a=await auditExternalCommerce(config,quote,fake());
 assert.deepEqual(a,{paymentIntent:pi,grossCents:1100,stripeSucceededRefundCents:300,localSucceededRefundCents:300,issues:[],decision:"matched"});
});
test("external refunds and disputes require review, even with familiar metadata",async()=>{
 const a=await auditExternalCommerce(config,quote,fake({refunds:[fact,{...external,metadata:fact.metadata}],disputes:[dispute]}));
 assert.equal(a.decision,"review");
 assert.equal(a.stripeSucceededRefundCents,500);
 assert.equal(a.localSucceededRefundCents,300);
 assert.deepEqual(a.issues.map(x=>x.kind),["external_refund","dispute"]);
});
test("pending external refund not counted as succeeded; missing or mismatched known refund flagged",async()=>{
 const a=await auditExternalCommerce(config,quote,fake({refunds:[{...external,status:"pending"}]}));
 assert.equal(a.stripeSucceededRefundCents,0);
 assert.deepEqual(a.issues.map(x=>x.kind),["external_refund","missing_refund"]);
 const b=await auditExternalCommerce(config,quote,fake({refunds:[{...fact,amount:301}]}));
 assert.equal(b.issues[0].kind,"refund_mismatch");
});
test("audit follows bounded pagination and fails closed on incomplete or duplicate lists",async()=>{
 const a=await auditExternalCommerce(config,quote,fake({pages:cursor=>({object:"list",has_more:!cursor,data:cursor?[external]:[fact]})}));
 assert.equal(a.issues[0].kind,"external_refund");
 await assert.rejects(auditExternalCommerce(config,quote,fake({pages:()=>({object:"list",has_more:true,data:[fact]})})),/PH_EXTERNAL_AUDIT_INVALID_FACT/);
 await assert.rejects(auditExternalCommerce(config,quote,fake({pages:cursor=>({object:"list",has_more:true,data:[{...fact,id:cursor?cursor+"X":"re_A"}]})})),/PH_EXTERNAL_AUDIT_INCOMPLETE/);
});
test("wrong account, live facts, invalid local input or excessive refunds fail safe",async()=>{
 await assert.rejects(auditExternalCommerce(config,quote,fake({account:"acct_Wrong"})),/SANDBOX_REQUIRED/);
 await assert.rejects(auditExternalCommerce(config,quote,fake({refunds:[{...fact,livemode:true}]})),/INVALID_FACT/);
 await assert.rejects(auditExternalCommerce(config,{...quote,refunds:[local,local]},fake()),/INVALID_LOCAL/);
 const a=await auditExternalCommerce(config,quote,fake({refunds:[fact,{...external,amount:1000}]}));
 assert.deepEqual(a.issues.map(x=>x.kind),["external_refund","refund_total_exceeds_gross"]);
});

import {runExternalAudit} from "../lib/external-audit-worker.ts";
import {edgeCommerce} from "../lib/edge-commerce.ts";
test("PH-034C worker records only complete results and idle is read-free",async()=>{
 const job={holdId:requestId,lease:requestId,quote};
 let saved=0;
 const store={claim:async()=>job,finish:async(j,r)=>{assert.equal(j,job);assert.equal(r.decision,"review");saved++;return {decision:r.decision};}};
 assert.deepEqual(await runExternalAudit(config,store,fake({refunds:[fact,external]})),{processed:1,decision:"review"});
 await assert.rejects(runExternalAudit(config,store,fake({account:"acct_Wrong"})),/SANDBOX_REQUIRED/);
 assert.equal(saved,1);
 assert.deepEqual(await runExternalAudit(config,{...store,claim:async()=>null},async()=>{throw Error("unexpected network");}),{processed:0,decision:"idle"});
});
test("PH-034C authorized idle scheduler processes one audit without payment/refund writes",async()=>{
 const env={SUPABASE_URL:"https://yozgttytfcfornpsxcie.supabase.co",SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_FictionalOnly12345"}),POTHEAD_STRIPE_SECRET_KEY:config.secret,POTHEAD_STRIPE_WEBHOOK_SECRET:"whsec_fixture"};
 const req=()=>new Request("https://edge.invalid",{method:"POST",headers:{"x-pothead-scheduler-key":"a".repeat(64)},body:JSON.stringify({action:"tick"})});
 let enabled=false,claimed=0,finished=0;
 const send=async(input,init)=>{
  const u=new URL(input);
  if(u.origin==="https://api.stripe.com")return fake()(input,init);
  const b=JSON.parse(init.body);
  if(u.pathname.endsWith("pothead_edge_authorize"))return Response.json(b.p_action==="tick"||(b.p_action==="audit"&&enabled));
  if(u.pathname.endsWith("pothead_unknown_creation_worker"))return Response.json(null);
  if(u.pathname.endsWith("pothead_external_audit_worker")){
   if(b.p_action==="claim"){claimed++;return Response.json({holdId:requestId,lease:requestId,quote});}
   if(b.p_action==="finish"){finished++;assert.equal(b.p_payload.result.decision,"matched");return Response.json({decision:"matched"});}
  }
  throw Error("unexpected endpoint");
 };
 assert.equal((await (await edgeCommerce(req(),env,send)).json()).idle,true);
 assert.equal(claimed,0);
 enabled=true;
 const r=await edgeCommerce(req(),env,send);
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).audit,{processed:1,decision:"matched"});
 assert.equal(claimed,1);assert.equal(finished,1);
});

import {preflightRefund} from "../lib/external-commerce-audit.ts";
const current={requestId:"00000000-0000-4000-8000-000000000002",orderId:"00000000-0000-4000-8000-000000000003",paymentIntent:pi,amountCents:200,currency:"usd",cancelOrder:false,state:"submitting",refundId:null,firstSubmitEpoch:100};
const lost={...fact,id:"re_Lost",amount:200,metadata:{refund_request_id:current.requestId,environment:"pothead-test"}};
test("PH-034D preflight allows only a complete matched snapshot and sufficient remainder",async()=>{
 assert.deepEqual(await preflightRefund(config,current,quote,fake()),{decision:"submit"});
 assert.deepEqual(await preflightRefund(config,{...current,amountCents:801},quote,fake()),{decision:"review"});
 assert.deepEqual(await preflightRefund(config,current,quote,fake({refunds:[fact,external]})),{decision:"review"});
 assert.deepEqual(await preflightRefund(config,current,quote,fake({disputes:[dispute]})),{decision:"review"});
 assert.deepEqual(await preflightRefund(config,current,quote,fake({refunds:[]})),{decision:"review"});
 await assert.rejects(preflightRefund(config,current,quote,fake({account:"acct_Wrong"})),/SANDBOX_REQUIRED/);
});
test("PH-034D lost submission is retrieved, never another POST; ambiguous matches require review",async()=>{
 assert.deepEqual(await preflightRefund(config,current,quote,fake({refunds:[fact,lost]})),{decision:"recover",refundId:lost.id});
 for(const patch of [{amount:201},{metadata:{...lost.metadata,environment:"wrong"}}]){
  assert.deepEqual(await preflightRefund(config,current,quote,fake({refunds:[fact,{...lost,...patch}]})),{decision:"review"});
 }
 assert.deepEqual(await preflightRefund(config,current,quote,fake({refunds:[fact,lost,{...lost,id:"re_Other"}]})),{decision:"review"});
 assert.deepEqual(await preflightRefund(config,current,quote,fake({refunds:[fact,lost,external]})),{decision:"review"});
 await assert.rejects(preflightRefund(config,current,quote,fake({pages:cursor=>({object:"list",has_more:true,data:[{...fact,id:cursor?cursor+"X":"re_A"}]})})),/INCOMPLETE/);
});

import {runRefundBatch} from "../lib/refund-worker.ts";
test("PH-034D worker never submits on review, recovery, stale authorization or missing context",async()=>{
 const calls=[];
 const job={requestId:current.requestId,lease:"fixture-lease",quote:current,preflight:{blocked:false,audit:quote,quote:current}};
 const store={schedule:async()=>1,claim:async()=>job,finish:async(j,f)=>{calls.push("finish");assert.equal(f.id,lost.id);return {state:"done",code:"succeeded"};},fail:async()=>{calls.push("fail");return "queued";},authorizeSubmit:async()=>{calls.push("authorize");return false;},review:async()=>{calls.push("review");return {state:"review",code:"external_preflight_review"};}};
 const submit=async()=>{calls.push("submit");throw Error("unexpected POST");};
 const retrieve=async(c,q,id)=>{calls.push("retrieve");assert.equal(id,lost.id);return lost;};
 await runRefundBatch(config,store,()=>100,submit,retrieve,async()=>({decision:"recover",refundId:lost.id}));
 assert.deepEqual(calls.splice(0),["retrieve","finish"]);
 await runRefundBatch(config,store,()=>100,submit,retrieve,async()=>({decision:"review"}));
 assert.deepEqual(calls.splice(0),["review"]);
 await runRefundBatch(config,store,()=>100,submit,retrieve,async()=>({decision:"submit"}));
 assert.deepEqual(calls.splice(0),["authorize","fail"]);
 job.preflight.blocked=true;
 await runRefundBatch(config,store,()=>100,submit,retrieve,async()=>{throw Error("unexpected scan");});
 assert.deepEqual(calls.splice(0),["review"]);
 delete job.preflight;
 await runRefundBatch(config,store,()=>100,submit,retrieve,async()=>({decision:"submit"}));
 assert.deepEqual(calls.splice(0),["fail"]);
});

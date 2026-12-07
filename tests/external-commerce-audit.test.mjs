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

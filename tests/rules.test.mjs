import test from "node:test";
import assert from "node:assert/strict";
import {MENU,RULES,DEMO_DROPS,DEMO_SLOTS,validateCart,validateDemoReview} from "../lib/rules.ts";
const line=(quantity,dropId="pilot",menuId="classic")=>({quantity,dropId,menuId});
const bag=(lines=[line(1)],dropId="pilot",slotId="s1")=>({lines,dropId,slotId});
test("approved capacity and six signatures",()=>{assert.equal(MENU.length,6);assert.equal(RULES.pilotCapacity,25);assert.equal(RULES.dropCapacity,40);assert.equal(RULES.intervalMinutes,20);assert.deepEqual(DEMO_DROPS.map(d=>d.capacity),[25,40]);assert.equal(DEMO_SLOTS.length,5)});
test("1–4 potatoes in one drop",()=>{for(let n=1;n<=4;n++)assert.deepEqual(validateCart([line(n)]),{ok:true,quantity:n});assert.equal(validateCart([line(2),line(2,"pilot","hotbox")]).ok,true)});
test("reject invalid quantities and empty cart",()=>{for(const q of [0,-1,1.1,NaN,Infinity,5,"2",null])assert.equal(validateCart([line(q)]).ok,false);assert.equal(validateCart([]).ok,false)});
test("reject aggregate overflow, mixed drops, duplicate and unknown items",()=>{assert.equal(validateCart([line(3),line(2,"pilot","hotbox")]).ok,false);assert.equal(validateCart([line(1),line(1,"regular","hotbox")]).ok,false);assert.equal(validateCart([line(1),line(1)]).ok,false);assert.equal(validateCart([line(1,"pilot","custom")]).ok,false)});
test("sample review accepts guest cart without contact information",()=>{assert.deepEqual(validateDemoReview(bag([line(4)])),{ok:true,quantity:4,dropId:"pilot",slotId:"s1"});assert.equal(validateDemoReview(bag([line(1,"regular")],"regular","s5")).ok,true)});
test("reject unknown drop, slot or mismatched bag",()=>{assert.equal(validateDemoReview(bag([line(1,"fake")],"fake")).ok,false);assert.equal(validateDemoReview(bag([line(1)],"pilot","fake")).ok,false);assert.equal(validateDemoReview(bag([line(1,"regular")])).ok,false)});
test("malformed JSON values never throw or pass",()=>{for(const value of [null,undefined,0,"bag",[],{},[null],{lines:null,dropId:"pilot",slotId:"s1"}])assert.equal(validateDemoReview(value).ok,false);for(const value of [null,{},["bad"],[null],[{quantity:1}]])assert.equal(validateCart(value).ok,false)});
test("reject unapproved custom fields, prices and contact data",()=>{assert.equal(validateDemoReview({...bag(),email:"fake@example.test"}).ok,false);assert.equal(validateDemoReview(bag([{...line(1),price:1}])).ok,false);assert.equal(validateDemoReview(bag([{...line(1),customBuild:"extra"}])).ok,false)});

import {OWNER_SECTIONS,overviewMetrics,filterOrders} from "../lib/owner-dashboard.ts";
test("owner dashboard exposes ten distinct sections and no hidden operations",()=>{assert.deepEqual(OWNER_SECTIONS.map(s=>s.id),["overview","orders","drops","menu","inventory","kitchen","finances","payments","brand","settings"]);});
test("overview excludes cancellations and distinguishes ready orders from potato counts",()=>{const orders=[{id:"abc",drop:"Pilot",status:"confirmed",quantity:3,subtotal_cents:3000,pickup:"2026-12-10T18:00:00Z",items:[{name:"Classic",quantity:3}]},{id:"def",drop:"Pilot",status:"ready",quantity:2,subtotal_cents:2400,pickup:"2026-12-10T17:40:00Z",items:[{name:"Hotbox",quantity:2}]},{id:"ghi",drop:"Regular",status:"cancelled",quantity:4,subtotal_cents:4000,pickup:"2026-12-10T18:20:00Z",items:[]},{id:"jkl",drop:"Pilot",status:"collected",quantity:1,subtotal_cents:1000,pickup:"2026-12-10T17:20:00Z",items:[]}];assert.deepEqual(overviewMetrics(orders,[{id:"d",label:"Pilot",status:"published",capacity:25,remaining:19}]),{bookedCents:6400,bookedPotatoes:6,awaitingPrep:3,readyOrders:1,collectedCents:1000,publishedDrops:1});assert.deepEqual(filterOrders(orders,"all","pilot").map(o=>o.id),["jkl","def","abc"]);assert.deepEqual(filterOrders(orders,"ready","hotbox").map(o=>o.id),["def"]);assert.equal(filterOrders(orders,"cancelled","pilot").length,0);});

import {quoteFromStoredLines,checkoutParameters,decidePayment,PREVIEW_ORIGIN} from "../lib/payment-contract.ts";
import {stripeTestConfig,createTestSession,retrieveTestSession} from "../lib/stripe-test.ts";
const reservationId="10000000-0000-4000-8000-000000000001",now=1796500000;
const quote=quoteFromStoredLines(reservationId,[{menuId:"classic",name:"Classic",quantity:2,unitCents:1250}],now,now+3600);
const cfg={secret:"sk_test_fixtureOnly"};
const facts={object:"checkout.session",id:"cs_test_fixture",livemode:false,mode:"payment",status:"open",payment_status:"unpaid",currency:"usd",amount_subtotal:2500,amount_total:2500,client_reference_id:reservationId,metadata:{reservation_id:reservationId,environment:"pothead-test"},expires_at:quote.expiresAt,payment_intent:null,total_details:{amount_tax:0,amount_discount:0,amount_shipping:0},url:"https://checkout.stripe.com/c/pay/cs_test_fixture"};
test("PH-030 test configuration rejects production, live keys and wrong project",()=>{const env={VERCEL_ENV:"preview",POTHEAD_STRIPE_TEST_ENABLED:"true",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_ORIGIN:PREVIEW_ORIGIN,POTHEAD_STRIPE_SECRET_KEY:cfg.secret};assert.deepEqual(stripeTestConfig(env),cfg);for(const patch of [{VERCEL_ENV:"production"},{POTHEAD_STRIPE_SECRET_KEY:"sk_live_fixture"},{POTHEAD_STRIPE_TEST_ENABLED:"false"},{POTHEAD_AUTH_PROJECT_REF:"wrong"},{POTHEAD_AUTH_ORIGIN:"https://example.com"}])assert.equal(stripeTestConfig({...env,...patch}),null);assert.equal(stripeTestConfig({}),null);});
test("PH-030 immutable server quote, fixed return URLs and explicit fictional tax",()=>{const p=checkoutParameters(quote);assert.equal(p.get("line_items[0][price_data][unit_amount]"),"1250");assert.equal(p.get("line_items[0][quantity]"),"2");assert.equal(p.get("expires_at"),String(now+2100));assert.equal(p.get("success_url"),PREVIEW_ORIGIN+"/guest/checkout?checkout=returned");assert.equal(p.get("automatic_tax[enabled]"),"false");assert.throws(()=>checkoutParameters({...quote,subtotalCents:1}));assert.throws(()=>quoteFromStoredLines(reservationId,[{menuId:"classic",name:"Classic",quantity:5,unitCents:1250}],now,now+3600));assert.throws(()=>quoteFromStoredLines(reservationId,quote.lines,now,now+1800));});
test("PH-030 checkout adapter retains exact idempotency key and payload across retries",async()=>{const calls=[];const send=async(url,init)=>{calls.push({url,method:init.method,key:init.headers["Idempotency-Key"],body:init.body.toString()});return Response.json(facts);};assert.deepEqual(await createTestSession(cfg,quote,now,send),{sessionId:facts.id,url:facts.url});await createTestSession(cfg,quote,now+10,send);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].url,"https://api.stripe.com/v1/checkout/sessions");assert.equal(calls[0].key,"pothead-test-checkout:"+reservationId);await assert.rejects(()=>createTestSession(cfg,quote,now+301,send),/RECONCILIATION/);await assert.rejects(()=>createTestSession({secret:"sk_live_fixture"},quote,now,send),/TEST_ONLY/);assert.equal(calls.length,2);});
test("PH-030 mismatched, live or redirected create responses rejected",async()=>{for(const patch of [{livemode:true},{amount_total:2499},{id:"cs_live_fixture"},{url:"https://example.com/c/pay/evil"},{currency:"eur"},{metadata:{reservation_id:"wrong"}},{payment_status:"paid"}])await assert.rejects(()=>createTestSession(cfg,quote,now,async()=>Response.json({...facts,...patch})),/RECONCILIATION/);await assert.rejects(()=>createTestSession(cfg,quote,now,async()=>new Response("failure",{status:500})),/UNCERTAIN/);});
test("PH-030 authoritative retrieval excludes customer details and rejects live sessions",async()=>{const result=await retrieveTestSession(cfg,facts.id,async()=>Response.json({...facts,customer_details:{email:"fixture@example.test"}}));assert.equal(result.id,facts.id);assert.equal("customer_details" in result,false);await assert.rejects(()=>retrieveTestSession(cfg,"cs_live_fixture",async()=>{throw Error("unexpected fetch");}),/TEST_ONLY/);});
test("PH-030 payment decisions are conservative and retry-safe",()=>{const record={quote,sessionId:facts.id,hold:"held",confirmedPaymentIntent:null};const paid={...facts,status:"complete",payment_status:"paid",payment_intent:"pi_fixture"};const expired={...facts,status:"expired"};assert.equal(decidePayment(record,facts),"wait");assert.equal(decidePayment(record,{...facts,status:"complete"}),"wait");assert.equal(decidePayment(record,paid),"confirm_once");assert.equal(decidePayment({...record,hold:"converted",confirmedPaymentIntent:"pi_fixture"},paid),"already_confirmed");assert.equal(decidePayment(record,expired),"release_once");assert.equal(decidePayment({...record,hold:"released"},expired),"already_released");assert.equal(decidePayment({...record,hold:"released"},paid),"manual_review");assert.equal(decidePayment({...record,hold:"converted",confirmedPaymentIntent:"pi_fixture"},expired),"manual_review");for(const patch of [{livemode:true},{amount_total:2499},{currency:"eur"},{id:"cs_test_other"},{payment_intent:null},{metadata:{reservation_id:"wrong"}},{expires_at:now}])assert.equal(decidePayment(record,{...paid,...patch}),"manual_review");assert.equal(decidePayment({...record,sessionId:null},paid),"manual_review");});

import {createHmac} from "node:crypto";
import {verifyWebhook,acceptWebhook,runRecoveryBatch,webhookConfig} from "../lib/payment-worker.ts";
const signingSecret="whsec_fixtureOnly";
const webhookEvent={object:"event",id:"evt_fixture",livemode:false,type:"checkout.session.completed",data:{object:{object:"checkout.session",id:facts.id,livemode:false,client_reference_id:reservationId,metadata:{reservation_id:reservationId,environment:"pothead-test"},amount_total:1,customer_details:{email:"fixture@example.test"}}}};
const rawEvent=e=>Buffer.from(JSON.stringify(e));
const signature=(raw,ts=now)=>"t="+ts+",v1="+createHmac("sha256",signingSecret).update(ts+".").update(raw).digest("hex");
const wc={stripe:cfg,signingSecret};
test("PH-031C raw signature, replay tolerance, rotation and minimal event",()=>{const raw=rawEvent(webhookEvent),sig=signature(raw);assert.deepEqual(verifyWebhook(raw,sig,signingSecret,now),{id:"evt_fixture",holdId:reservationId,sessionId:facts.id});assert.ok(verifyWebhook(raw,sig+",v1="+"0".repeat(64)+",payload=debug",signingSecret,now));for(const [body,header,clock] of [[Buffer.concat([raw,Buffer.from(" ")]),sig,now],[raw,sig.replace("v1=","v0="),now],[raw,sig,now+301],[raw,sig,now-301],[raw,sig+",t="+now,now],[Buffer.alloc(262145),sig,now]])assert.throws(()=>verifyWebhook(body,header,signingSecret,clock),/WEBHOOK_INVALID/);});
test("PH-031C live events and foreign metadata fail closed",()=>{for(const event of [{...webhookEvent,livemode:true},{...webhookEvent,account:"acct_other"},{...webhookEvent,data:{object:{...webhookEvent.data.object,client_reference_id:"other"}}}]){const raw=rawEvent(event);assert.throws(()=>verifyWebhook(raw,signature(raw),signingSecret,now));}const unrelated=rawEvent({...webhookEvent,type:"charge.succeeded"});assert.equal(verifyWebhook(unrelated,signature(unrelated),signingSecret,now),null);assert.equal(webhookConfig({}),null);});
test("PH-031C acknowledge only after durable enqueue; reject invalid or disabled",async()=>{const raw=rawEvent(webhookEvent);let calls=0;const store={enqueue:async e=>{calls++;assert.equal(e.id,"evt_fixture");assert.equal("customer_details" in e,false);return "queued";}};assert.deepEqual(await acceptWebhook(null,raw,signature(raw),now,store),{status:503});assert.deepEqual(await acceptWebhook(wc,raw,"bad",now,store),{status:400});assert.equal(calls,0);assert.deepEqual(await acceptWebhook(wc,raw,signature(raw),now,store),{status:200});assert.equal(calls,1);assert.deepEqual(await acceptWebhook(wc,raw,signature(raw),now,{enqueue:async()=>{throw Error("database unavailable");}}),{status:503});});
test("PH-031C recovery uses fresh authoritative facts, bounds batches and retries failures",async()=>{const jobs=[{id:"evt_fixture",holdId:reservationId,sessionId:facts.id,kind:"webhook",lease:"lease1",attempt:1},{id:"reconcile_unsent",holdId:reservationId,sessionId:null,kind:"unsent",lease:"lease2",attempt:1},{id:"evt_failed",holdId:reservationId,sessionId:facts.id,kind:"poll",lease:"lease3",attempt:1}];let retrievals=0,finished=[],failures=[];const store={schedule:async n=>{assert.equal(n,100);return 1;},claim:async()=>jobs.shift()??null,finish:async(j,f)=>{finished.push([j.id,f]);return {state:"done",code:"wait"};},fail:async j=>{failures.push(j.id);return "queued";}};const out=await runRecoveryBatch(wc,store,3,async(c,id)=>{assert.equal(id,facts.id);if(++retrievals===2)throw Error("timeout");return facts;});assert.deepEqual(out,{scheduled:1,completed:2,reviews:0,failed:1});assert.deepEqual(finished,[["evt_fixture",facts],["reconcile_unsent",null]]);assert.deepEqual(failures,["evt_failed"]);await assert.rejects(()=>runRecoveryBatch(null,store),/DISABLED/);await assert.rejects(()=>runRecoveryBatch(wc,store,11),/LIMIT/);});

import {submitTestRefund,retrieveTestRefund} from "../lib/stripe-refund-test.ts";
const refundQuote={requestId:"30000000-0000-4000-8000-000000000001",orderId:"30000000-0000-4000-8000-000000000002",paymentIntent:"pi_fixture",amountCents:300,currency:"usd",cancelOrder:false,state:"submitting",refundId:null,firstSubmitEpoch:now};
const refundFacts={object:"refund",id:"re_fixture",amount:300,currency:"usd",payment_intent:"pi_fixture",metadata:{refund_request_id:refundQuote.requestId,environment:"pothead-test"},status:"pending"};
test("PH-032 refund create uses stored amount and immutable retry identity",async()=>{const calls=[];const send=async(url,init)=>{calls.push({url,method:init.method,key:init.headers["Idempotency-Key"],body:init.body.toString()});return Response.json(refundFacts);};assert.deepEqual(await submitTestRefund(cfg,refundQuote,now,send),refundFacts);await submitTestRefund(cfg,refundQuote,now+10,send);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].url,"https://api.stripe.com/v1/refunds");assert.equal(calls[0].key,"pothead-test-refund:"+refundQuote.requestId);assert.equal(new URLSearchParams(calls[0].body).get("amount"),"300");await assert.rejects(()=>submitTestRefund(cfg,refundQuote,now+72000,send),/REVIEW/);await assert.rejects(()=>submitTestRefund(cfg,{...refundQuote,state:"requested"},now,send),/REVIEW/);await assert.rejects(()=>submitTestRefund({secret:"sk_live_fixture"},refundQuote,now,send),/TEST_ONLY/);assert.equal(calls.length,2);});
test("PH-032 refund observation validates amount, intent, metadata and status",async()=>{for(const patch of [{amount:299},{payment_intent:"pi_other"},{currency:"eur"},{livemode:true},{metadata:{}},{status:"unknown"},{id:"re_other"}])await assert.rejects(()=>retrieveTestRefund(cfg,refundQuote,"re_fixture",async()=>Response.json({...refundFacts,...patch})),/REVIEW/);for(const status of ["pending","requires_action","failed","canceled","succeeded"]){const r=await retrieveTestRefund(cfg,refundQuote,"re_fixture",async()=>Response.json({...refundFacts,status,customer:"cus_fixture"}));assert.equal(r.status,status);assert.equal("customer" in r,false);}await assert.rejects(()=>submitTestRefund(cfg,refundQuote,now,async()=>new Response("error",{status:500})),/UNCERTAIN/);});

import {commerceConfig,commerceStore,workerAuthorized,boundedRaw,canonicalCommerceRequest} from "../lib/commerce-transport.ts";
test("PH-033A worker transport is pinned to isolated preview and disabled by default",()=>{const env={VERCEL_ENV:"preview",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_URL:"https://yozgttytfcfornpsxcie.supabase.co",POTHEAD_AUTH_ORIGIN:PREVIEW_ORIGIN,POTHEAD_STRIPE_TEST_ENABLED:"true",POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_STRIPE_WEBHOOK_ENABLED:"true",POTHEAD_STRIPE_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_COMMERCE_WORKER_ENABLED:"true",POTHEAD_COMMERCE_DB_SECRET:"sb_secret_fixtureOnly1234567890"};assert.ok(commerceConfig(env));for(const patch of [{VERCEL_ENV:"production"},{POTHEAD_AUTH_URL:"https://wrong.supabase.co"},{POTHEAD_COMMERCE_WORKER_ENABLED:"false"},{POTHEAD_COMMERCE_DB_SECRET:"sb_publishable_fixture"},{POTHEAD_STRIPE_SECRET_KEY:"sk_live_fixture"}])assert.equal(commerceConfig({...env,...patch}),null);assert.equal(commerceConfig({}),null);assert.equal(canonicalCommerceRequest(new Request(PREVIEW_ORIGIN+"/api/stripe/webhook")),true);assert.equal(canonicalCommerceRequest(new Request("https://example.com/api/stripe/webhook")),false);});
test("PH-033A worker bearer token and bounded raw input",async()=>{const t="a".repeat(64);assert.equal(workerAuthorized("Bearer "+t,t),true);assert.equal(workerAuthorized("Bearer "+"b".repeat(64),t),false);assert.equal(workerAuthorized(null,t),false);assert.equal(workerAuthorized("Bearer "+t,undefined),false);assert.deepEqual(await boundedRaw(new Request("https://example.com",{method:"POST",body:"abc"}),3),new Uint8Array([97,98,99]));assert.equal(await boundedRaw(new Request("https://example.com",{method:"POST",body:"abcd"}),3),null);});
test("PH-033A store uses only fixed RPC and exact lease",async()=>{const calls=[];const key="sb_secret_fixtureOnly1234567890";const store=commerceStore(key,async(url,init)=>{calls.push({url,headers:init.headers,body:JSON.parse(init.body)});return Response.json({state:"done",code:"wait"});});await store.finish({id:"evt_fixture",lease:"lease-fixture"},facts);assert.equal(calls[0].url,"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_commerce_worker");assert.equal(calls[0].headers.apikey,key);assert.equal(calls[0].headers.Authorization,undefined);assert.deepEqual(calls[0].body,{p_action:"finish",p_payload:{job:"evt_fixture",lease:"lease-fixture",facts}});await assert.rejects(()=>commerceStore(key,async()=>new Response("failure",{status:503})).claim(),/UNAVAILABLE/);});

import {ownerTestCheckout} from "../lib/owner-checkout.ts";
test("PH-033B checkout persists creation before network and attachment before URL",async()=>{const input={drop:reservationId,slot:reservationId,key:reservationId,lines:[]};const calls=[];const hold={...quote,state:"held",phase:"unstarted",sessionId:null};const s={sessionId:facts.id,url:facts.url};const store={reserve:async()=>{calls.push("reserve");return hold;},begin:async()=>{calls.push("begin");return {...hold,phase:"creating"};},attach:async(id,sid)=>{calls.push("attach");assert.equal(sid,s.sessionId);return {...hold,phase:"attached",sessionId:sid};}};assert.deepEqual(await ownerTestCheckout(cfg,input,store,()=>now,async()=>{calls.push("stripe");return s;}),{reservationId,state:"held",url:s.url});assert.deepEqual(calls,["reserve","begin","stripe","attach"]);await assert.rejects(()=>ownerTestCheckout(cfg,input,{...store,attach:async()=>{throw Error("lost attach");}},()=>now,async()=>s),/lost attach/);});
test("PH-033B attached checkout resumes same session; terminal reservation never recreates",async()=>{const input={drop:reservationId,slot:reservationId,key:reservationId,lines:[]};const base={...quote,state:"held",phase:"attached",sessionId:facts.id};const store={reserve:async()=>base,begin:async()=>{throw Error("unexpected begin");},attach:async()=>{throw Error("unexpected attach");}};const out=await ownerTestCheckout(cfg,input,store,()=>now,async()=>{throw Error("unexpected create");},async(c,q,id)=>{assert.equal(id,facts.id);return {sessionId:id,url:facts.url};});assert.equal(out.url,facts.url);assert.deepEqual(await ownerTestCheckout(cfg,input,{...store,reserve:async()=>({...base,state:"converted"})}),{reservationId,state:"converted",url:null});});

import {runRefundBatch} from "../lib/refund-worker.ts";
import {refundStore} from "../lib/commerce-transport.ts";
test("PH-033C refund worker submits only durable approved quote and then polls known refund",async()=>{
 const calls=[],q={...refundQuote},job={requestId:q.requestId,lease:"lease-fixture",quote:q,preflight:{blocked:false,quote:q,audit:{paymentIntent:q.paymentIntent,grossCents:1100,refunds:[]}}};
 const store={schedule:async n=>{assert.equal(n,100);return 1;},claim:async()=>job,finish:async(j,f)=>{assert.equal(j,job);assert.equal(f,refundFacts);calls.push("finish");return {state:"queued",code:"pending"};},fail:async()=>{throw Error("unexpected fail");},authorizeSubmit:async()=>{calls.push("authorize");return true;},review:async()=>{throw Error("unexpected review");}};
 const submit=async(c,q2,t)=>{assert.equal(q2,q);assert.equal(t,now);calls.push("submit");return refundFacts;};
 const retrieve=async(c,q2,id)=>{assert.equal(id,refundFacts.id);calls.push("retrieve");return refundFacts;};
 await runRefundBatch(cfg,store,()=>now,submit,retrieve,async()=>{calls.push("preflight");return {decision:"submit"};});
 assert.deepEqual(calls,["preflight","authorize","submit","finish"]);
 calls.length=0;job.quote={...q,state:"pending",refundId:refundFacts.id};
 await runRefundBatch(cfg,store,()=>now,submit,retrieve);
 assert.deepEqual(calls,["retrieve","finish"]);
});
test("PH-033C ambiguous refund timeout retains request; never force success",async()=>{
 const job={requestId:refundQuote.requestId,lease:"lease",quote:refundQuote,preflight:{blocked:false,quote:refundQuote,audit:{paymentIntent:refundQuote.paymentIntent,grossCents:1100,refunds:[]}}};
 const calls=[];const store={schedule:async()=>0,claim:async()=>job,finish:async()=>{throw Error("unexpected finish");},fail:async j=>{assert.equal(j,job);calls.push("retry");return "queued";},authorizeSubmit:async()=>true,review:async()=>{throw Error("unexpected review");}};
 const result=await runRefundBatch(cfg,store,()=>now,async()=>{throw Error("network timeout");},undefined,async()=>({decision:"submit"}));
 assert.equal(result.state,"queued");assert.deepEqual(calls,["retry"]);
 await assert.rejects(()=>runRefundBatch({secret:"sk_live_fixture"},store),/DISABLED/);
});
test("PH-033C refund transport sends only fixed RPC and current lease",async()=>{
 const calls=[];const store=refundStore("sb_secret_fixtureOnly1234567890",async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json({state:"done",code:"succeeded"});});
 await store.finish({requestId:refundQuote.requestId,lease:"lease-fixture",quote:refundQuote},refundFacts);
 assert.equal(calls[0].url,"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_refund_worker");
 assert.deepEqual(calls[0].body,{p_action:"finish",p_payload:{request:refundQuote.requestId,lease:"lease-fixture",facts:refundFacts}});
});

import {sandboxReadiness} from "../lib/sandbox-readiness.ts";
test("PH-033D preflight redacts credentials and fails closed outside preview",()=>{const env={VERCEL_ENV:"preview",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_URL:"https://yozgttytfcfornpsxcie.supabase.co",POTHEAD_AUTH_ORIGIN:PREVIEW_ORIGIN,POTHEAD_STRIPE_TEST_ENABLED:"true",POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_STRIPE_WEBHOOK_ENABLED:"true",POTHEAD_STRIPE_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_COMMERCE_WORKER_ENABLED:"true",POTHEAD_COMMERCE_DB_SECRET:"sb_secret_fixtureOnly1234567890",POTHEAD_COMMERCE_WORKER_TOKEN:"a".repeat(64),POTHEAD_COMMERCE_MANUAL_RECOVERY_ENABLED:"true"};const r=sandboxReadiness(env);assert.equal(r.manual,true);assert.equal(r.checkout,false);assert.equal(r.refund,false);assert.ok(Object.values(r).every(v=>typeof v==="boolean"));assert.equal(sandboxReadiness({...env,VERCEL_ENV:"production"}).manual,false);assert.equal(sandboxReadiness({...env,POTHEAD_STRIPE_SECRET_KEY:"sk_live_fixture"}).transport,false);assert.equal(sandboxReadiness({...env,POTHEAD_COMMERCE_MANUAL_RECOVERY_ENABLED:"false"}).manual,false);});

import {sandboxCredentials,supervisedCommerceConfig,verifySandboxAccount,SANDBOX_ACCOUNT_ID} from "../lib/commerce-transport.ts";
test("PH-033D sandbox identity and supervised polling do not require webhook signing key",async()=>{
 const env={VERCEL_ENV:"preview",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_URL:"https://yozgttytfcfornpsxcie.supabase.co",POTHEAD_AUTH_ORIGIN:PREVIEW_ORIGIN,POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_COMMERCE_DB_SECRET:"sb_secret_fixtureOnly1234567890"};
 assert.ok(sandboxCredentials(env));assert.equal(supervisedCommerceConfig(env),null);
 const enabled={...env,POTHEAD_STRIPE_TEST_ENABLED:"true",POTHEAD_COMMERCE_WORKER_ENABLED:"true",POTHEAD_COMMERCE_MANUAL_RECOVERY_ENABLED:"true",POTHEAD_COMMERCE_CHECKOUT_ENABLED:"true"};
 assert.ok(supervisedCommerceConfig(enabled));assert.equal(commerceConfig(enabled),null);assert.equal(sandboxReadiness(enabled).checkout,true);assert.equal(sandboxReadiness(enabled).webhook,false);
 assert.equal(sandboxCredentials({...env,VERCEL_ENV:"production"}),null);
 const send=async(url,init)=>{assert.equal(url,"https://api.stripe.com/v1/account");assert.equal(init.method,"GET");return Response.json({object:"account",id:SANDBOX_ACCOUNT_ID});};
 assert.equal(await verifySandboxAccount(cfg,send),true);
 assert.equal(await verifySandboxAccount(cfg,async()=>Response.json({object:"account",id:"acct_wrong"})),false);
 assert.equal(await verifySandboxAccount({secret:"sk_live_fixture"},async()=>{throw Error("unexpected fetch");}),false);
});

import {verifySandboxDatabase} from "../lib/commerce-transport.ts";
test("PH-033D read-only database permission probe never invokes a mutation",async()=>{
 const key="sb_secret_fixtureOnly1234567890";
 const send=async(url,init)=>{assert.equal(url,"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_commerce_worker");assert.equal(init.headers.apikey,key);assert.deepEqual(JSON.parse(init.body),{p_action:"preflight_read_only",p_payload:{}});return Response.json({code:"P0001",message:"PH_COMMERCE_WORKER_DISABLED"},{status:400});};
 assert.equal(await verifySandboxDatabase(key,send),true);
 assert.equal(await verifySandboxDatabase(key,async()=>Response.json({code:"P0001",message:"PH_INVALID_WORKER_REQUEST"},{status:400})),true);
 assert.equal(await verifySandboxDatabase(key,async()=>Response.json({code:"42501",message:"permission denied"},{status:403})),false);
 assert.equal(await verifySandboxDatabase(key,async()=>Response.json({ok:true})),false);
 assert.equal(await verifySandboxDatabase("sb_publishable_fixture",send),false);
});

import {StripeCheckoutError} from "../lib/stripe-test.ts";
test("PH-033D checkout rejection retains only redacted diagnostic fields",async()=>{
 await assert.rejects(()=>createTestSession(cfg,quote,now,async()=>Response.json({error:{code:"parameter_unknown",param:"adaptive_pricing[enabled]",message:"private data must never be retained",payment_intent:{client_secret:"secret"}}},{status:400,headers:{"request-id":"req_fixture"}})),e=>e instanceof StripeCheckoutError&&e.status===400&&e.stripeCode==="parameter_unknown"&&e.parameter==="adaptive_pricing[enabled]"&&e.requestId==="req_fixture"&&!JSON.stringify(e).includes("private data")&&!JSON.stringify(e).includes("client_secret"));
 await assert.rejects(()=>createTestSession(cfg,quote,now,async()=>Response.json({error:{code:"bad code",param:"https://example.com"}},{status:400})),e=>e instanceof StripeCheckoutError&&e.stripeCode==="unknown"&&e.parameter==="unknown");
});

import {LEGACY_CHECKOUT_RESERVATION} from "../lib/payment-contract.ts";
test("PH-033D current Stripe card filter and storefront return; legacy payload preserved",()=>{const p=checkoutParameters(quote);assert.equal(p.get("allowed_payment_method_types[0]"),"card");assert.equal(p.has("payment_method_types[0]"),false);assert.equal(p.get("success_url"),PREVIEW_ORIGIN+"/guest/checkout?checkout=returned");const legacy=checkoutParameters({...quote,reservationId:LEGACY_CHECKOUT_RESERVATION});assert.equal(legacy.get("payment_method_types[0]"),"card");assert.equal(legacy.get("success_url"),PREVIEW_ORIGIN+"/owner?checkout=returned");});

import {isTestCheckoutUrl} from "../lib/payment-contract.ts";
import {resumeTestSession} from "../lib/stripe-test.ts";
test("PH-033D real hosted Checkout path variants, session binding and same-session resume",async()=>{
 for(const prefix of ["c","g"]){const url="https://checkout.stripe.com/"+prefix+"/pay/"+facts.id+"#fixture";assert.equal(isTestCheckoutUrl(url,facts.id),true);assert.deepEqual(await createTestSession(cfg,quote,now,async()=>Response.json({...facts,url})),{sessionId:facts.id,url});assert.deepEqual(await resumeTestSession(cfg,quote,facts.id,async()=>Response.json({...facts,url})),{sessionId:facts.id,url});}
 for(const url of ["https://checkout.stripe.com.evil.test/g/pay/"+facts.id,"https://user@checkout.stripe.com/g/pay/"+facts.id,"https://checkout.stripe.com/g/pay/cs_live_fixture","https://checkout.stripe.com/g/pay/cs_test_other","https://checkout.stripe.com/g/pay/"+facts.id+"/extra","https://checkout.stripe.com/other/pay/"+facts.id]){assert.equal(isTestCheckoutUrl(url,facts.id),false);await assert.rejects(()=>createTestSession(cfg,quote,now,async()=>Response.json({...facts,url})),/RECONCILIATION/);}
});

import {confirmCheckout} from "../lib/checkout-confirmation.ts";
test("PH-033E1 return checks authoritative attached session, not redirect",async()=>{
 const snapshot={reservationId,state:"held",phase:"attached",sessionId:facts.id,receipt:null,decision:null};
 let calls=[];const receipt={orderId:"fixture",status:"confirmed",quantity:2,subtotalCents:2500};
 const store=async(id,f)=>{calls.push(f);return f?{...snapshot,state:"converted",receipt,decision:"confirm_once"}:snapshot;};
 const open=await confirmCheckout(cfg,reservationId,store,async()=>facts);
 assert.equal(open.receipt,null);assert.equal(calls.length,1);
 calls=[];const paid={...facts,status:"complete",payment_status:"paid",payment_intent:"pi_fixture"};
 const result=await confirmCheckout(cfg,reservationId,store,async()=>paid);
 assert.equal(result.receipt,receipt);assert.deepEqual(calls,[null,paid]);assert.equal("sessionId" in result,false);
 await assert.rejects(()=>confirmCheckout(cfg,reservationId,store,async()=>({...paid,client_reference_id:"wrong"})),/REVIEW/);
});

import {edgeCommerceConfig,edgeCommerce} from "../lib/edge-commerce.ts";
test("PH-033F1 edge ingress pins preview, rejects live key and unsigned calls",async()=>{
 const env={SUPABASE_URL:"https://yozgttytfcfornpsxcie.supabase.co",SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixtureOnly_1234567890"}),POTHEAD_STRIPE_SECRET_KEY:cfg.secret,POTHEAD_STRIPE_WEBHOOK_SECRET:signingSecret};
 assert.equal(edgeCommerceConfig({...env,SUPABASE_URL:"https://production.supabase.co"}),null);
 assert.equal(edgeCommerceConfig({...env,POTHEAD_STRIPE_SECRET_KEY:"sk_live_fixture"}).stripe,null);
 const request=(headers={},body="{}")=>new Request("https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox",{method:"POST",headers,body});
 const never=async()=>{throw Error("unexpected fetch");};
 assert.equal((await edgeCommerce(request(),env,never,()=>now)).status,403);
 assert.equal((await edgeCommerce(request({"stripe-signature":"bad"}),env,never,()=>now)).status,400);
 const raw=JSON.stringify(webhookEvent);const sig=signature(Buffer.from(raw));let calls=[];
 const send=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json(url.endsWith("pothead_edge_authorize")?true:"queued");};
 assert.equal((await edgeCommerce(request({"stripe-signature":sig},raw),env,send,()=>now)).status,200);
 assert.equal(calls.length,2);assert.equal(calls[1].body.p_action,"enqueue");assert.equal(calls[1].body.p_payload.event,"evt_fixture");assert.equal("customer_details" in calls[1].body.p_payload,false);
 assert.equal((await edgeCommerce(request({"stripe-signature":sig},raw),env,async()=>Response.json(false),()=>now)).status,503);
 assert.equal((await edgeCommerce(request({"x-pothead-scheduler-key":"a".repeat(64)},'{"action":"tick"}'),env,async()=>Response.json(false),()=>now)).status,403);
});

import {discoverUnknownSession} from "../lib/unknown-creation.ts";
test("PH-033F2 bounded unknown creation discovery requires complete unique result",async()=>{
 const q={jobId:"reconcile_fixture",holdId:reservationId,windowStart:1000,windowEnd:3220};
 const item=(id,ref)=>({object:"checkout.session",id,livemode:false,created:1100,client_reference_id:ref,metadata:{reservation_id:ref}});
 const list=(data,has_more=false)=>Response.json({object:"list",data,has_more});
 let calls=0;
 const found=await discoverUnknownSession(cfg,q,async(url)=>{calls++;assert.ok(url.includes("created%5Bgte%5D=1000"));return calls===1?list([item("cs_test_other","other")],true):list([item("cs_test_match",reservationId)]);});
 assert.equal(found.sessionId,"cs_test_match");assert.equal(found.pages,2);assert.equal(found.complete,true);
 const absent=await discoverUnknownSession(cfg,q,async()=>list([]));assert.equal(absent.matches,0);assert.equal(absent.sessionId,null);
 const many=await discoverUnknownSession(cfg,q,async()=>list([item("cs_test_one",reservationId),item("cs_test_two",reservationId)]));assert.equal(many.sessionId,null);assert.equal(many.matches,2);
 calls=0;const truncated=await discoverUnknownSession(cfg,q,async()=>list([item("cs_test_page"+(++calls),reservationId)],true));assert.equal(truncated.complete,false);assert.equal(truncated.sessionId,null);assert.equal(calls,3);
 await assert.rejects(()=>discoverUnknownSession(cfg,q,async()=>list([{...item("cs_test_live",reservationId),livemode:true}])),/INVALID_LIST/);
});

import {ownerPaymentQuery,parseSavedRefund} from "../lib/owner-payment-navigation.ts";
test("PH-033F3 owner login target is fixed and only valid payment IDs survive",()=>{
 const drop="033d0000-0000-4000-8000-000000000001",order="67a2ca6f-b7ae-4599-ab33-6efcc03106a5";
 assert.equal(ownerPaymentQuery({section:"payments",drop,order}),"?section=payments&drop="+drop+"&order="+order);
 assert.equal(ownerPaymentQuery({section:"https://evil.test",drop,order}),"");
 assert.equal(ownerPaymentQuery({section:"payments",drop:"//evil.test",order}),"");
 assert.equal(ownerPaymentQuery({section:"payments",drop,order:"https://evil.test"}),"?section=payments&drop="+drop);
});
test("PH-033F3 reload preserves exact test refund approval; invalid storage rejected",()=>{
 const drop="033d0000-0000-4000-8000-000000000001",order="67a2ca6f-b7ae-4599-ab33-6efcc03106a5",request={action:"approve_refund",id:"12345678-1234-4234-8234-123456789abc",order,amount:300,cancel:false,reason:"Partial refund test"};
 const saved={drop,request};assert.deepEqual(parseSavedRefund(JSON.stringify(saved)),saved);
 for(const invalid of [{...saved,drop:"other"},{...saved,request:{...request,amount:3.5}},{...saved,request:{...request,cancel:"false"}},{...saved,request:{...request,reason:""}},{...saved,request:{...request,token:"secret"}}])assert.equal(parseSavedRefund(JSON.stringify(invalid)),null);
 assert.equal(parseSavedRefund("not json"),null);
});

import {orderQueueCounts,activePickupOrders,orderStatusLabel,OWNER_NAV_GROUPS} from "../lib/owner-dashboard.ts";
test("owner service board counts and sorts unfinished orders without terminal or unknown states",()=>{
 const orders=["confirmed","preparing","ready","collected","cancelled","unknown"].map((status,i)=>({id:String(i),status,drop:"Sample",quantity:1,subtotal_cents:1000,pickup:"2026-12-10T"+String(20-i).padStart(2,"0")+":00:00Z",items:[{name:"Classic",quantity:1}]}));
 assert.deepEqual(orderQueueCounts(orders),{active:3,confirmed:1,preparing:1,ready:1,collected:1,cancelled:1,all:6});
 assert.deepEqual(activePickupOrders(orders).map(o=>o.status),["ready","preparing","confirmed"]);
 assert.equal(filterOrders(orders,"active","Classic").length,3);
 assert.equal(orderStatusLabel("ready"),"Ready for pickup");
 assert.equal(orderStatusLabel("unknown"),"Unknown status");
 assert.equal(new Set(OWNER_NAV_GROUPS.flatMap(g=>g.ids)).size,10);
});

import {ownerWorkspaceQuery} from "../lib/owner-payment-navigation.ts";
test("owner navigation preserves known sections after sign in without accepting external redirects",()=>{
 const drop="033d0000-0000-4000-8000-000000000001",order="67a2ca6f-b7ae-4599-ab33-6efcc03106a5";
 for(const section of ["orders","drops","menu","inventory","kitchen","finances","settings"])assert.equal(ownerWorkspaceQuery({section,drop,order}),"?section="+section);
 assert.equal(ownerWorkspaceQuery({section:"payments",drop,order}),"?section=payments&drop="+drop+"&order="+order);
 assert.equal(ownerWorkspaceQuery({section:"payments",drop:"invalid"}),"?section=payments");
 for(const section of ["overview","https://evil.test","//evil.test","orders&state=denied",null])assert.equal(ownerWorkspaceQuery({section}),"");
});

import {availableBagLimit} from "../lib/order-presentation.ts";
test("PH-050G bag must fit a single available pickup interval and available menu items",()=>{
 const drop=(remaining,items,slots)=>({remaining,items:items.map(remaining=>({remaining})),slots:slots.map(remaining=>({remaining}))});
 assert.equal(availableBagLimit(drop(20,[10,10],[2,3])),3);
 assert.equal(availableBagLimit(drop(20,[1,1],[10])),2);
 assert.equal(availableBagLimit(drop(1,[10],[10])),1);
 assert.equal(availableBagLimit(drop(20,[10],[20])),4);
 for(const d of [drop(0,[10],[10]),drop(20,[0],[10]),drop(20,[10],[0,0]),drop(20,[10],[]),drop(20,[],[10]),drop(NaN,[10],[10]),drop(20,[10],[-2,1.5])])assert.equal(availableBagLimit(d),0);
});

import {contactFieldErrors} from "../lib/checkout-contact.ts";
test("PH-050G checkout field errors align with authoritative contact parser",async()=>{
 const {emptyContact,parseCheckoutContact}=await import("../lib/checkout-contact.ts");
 const valid={...emptyContact,firstName:"Test",email:"checkout@example.invalid",phone:"(903) 555-0100",vehicleMake:"Ford",vehicleModel:"F-150",vehicleColor:"White"};
 assert.deepEqual(contactFieldErrors(valid),{});
 assert.equal(parseCheckoutContact(valid).phone,"+19035550100");
 assert.equal(parseCheckoutContact(valid).emailMarketingOptIn,false);
 assert.equal(parseCheckoutContact(valid).smsOrderOptIn,false);
 assert.equal(Object.keys(contactFieldErrors(emptyContact)).length,6);
 for(const [key,value] of [["email","bad"],["email","x..y@example.invalid"],["phone","555"],["firstName"," "],["lastName","x".repeat(81)],["vehicleMake",""],["vehicleModel","x".repeat(61)],["vehicleColor","\n"]]){
  const invalid={...valid,[key]:value};
  assert.deepEqual(Object.keys(contactFieldErrors(invalid)),[key]);
  assert.throws(()=>parseCheckoutContact(invalid),/PH_INVALID_CONTACT/);
 }
});

import {kitchenOrderActions} from "../lib/owner-dashboard.ts";
test("PH-050F kitchen cancellation requires explicit demo mode and confirmed state",()=>{
 assert.deepEqual(kitchenOrderActions("confirmed","demo"),["preparing","cancelled"]);
 for(const mode of ["stripe_test","unknown","",undefined])assert.deepEqual(kitchenOrderActions("confirmed",mode),["preparing"]);
 for(const mode of ["demo","stripe_test",undefined]){
  assert.deepEqual(kitchenOrderActions("preparing",mode),["ready"]);
  assert.deepEqual(kitchenOrderActions("ready",mode),["collected"]);
  for(const status of ["collected","cancelled","unknown"])assert.deepEqual(kitchenOrderActions(status,mode),[]);
 }
});

import {canApproveRefund,filterPaidOrders} from "../lib/owner-payment-navigation.ts";
test("PH-050F refund form retains cancellation and review constraints",()=>{
 const order={order_id:"fixture-A",status:"confirmed",blocked:false,refundable_cents:1100};
 assert.equal(canApproveRefund(order,300,false,"test"),true);
 assert.equal(canApproveRefund(order,1100,false,"test"),false);
 assert.equal(canApproveRefund(order,1100,true,"test"),true);
 assert.equal(canApproveRefund(order,300,true,"test"),false);
 for(const amount of [0,-1,1101,1.5,NaN])assert.equal(canApproveRefund(order,amount,false,"test"),false);
 assert.equal(canApproveRefund(order,300,false," "),false);
 assert.equal(canApproveRefund({...order,blocked:true},300,false,"test"),false);
 assert.equal(canApproveRefund({...order,status:"cancelled"},300,false,"test"),false);
 assert.equal(canApproveRefund({...order,status:"ready"},1100,true,"test"),false);
 assert.equal(canApproveRefund({...order,status:"ready"},1100,false,"test"),true);
 const rows=[order,{...order,order_id:"fixture-B",blocked:true},{...order,order_id:"fixture-C",status:"cancelled"}];
 assert.deepEqual(filterPaidOrders(rows,"refundable","").map(x=>x.order_id),["fixture-A"]);
 assert.deepEqual(filterPaidOrders(rows,"blocked","FIXTURE-b").map(x=>x.order_id),["fixture-B"]);
 assert.deepEqual(filterPaidOrders(rows,"all","fixture-c").map(x=>x.order_id),["fixture-C"]);
});

import {reconcileBag} from "../lib/order-presentation.ts";
test("PH-050I catalog refresh preserves valid bag, never silently adopts a changed quote",()=>{
 const before={remaining:4,items:[{id:"a",price_cents:1400,remaining:3},{id:"b",price_cents:1500,remaining:3}],slots:[{id:"s",remaining:4}]};
 assert.deepEqual(reconcileBag(before,before,{a:2,b:1},"s"),{qty:{a:2,b:1},slot:"s",changed:false});
 const changed={...before,items:[{...before.items[0],price_cents:1600},before.items[1]]};
 assert.deepEqual(reconcileBag(before,changed,{a:2,b:1},"s"),{qty:{b:1},slot:"s",changed:true});
 const limited={...before,remaining:2,slots:[{id:"s",remaining:1},{id:"t",remaining:2}]};
 assert.deepEqual(reconcileBag(before,limited,{a:2,b:1},"s"),{qty:{a:2},slot:"",changed:true});
 assert.deepEqual(reconcileBag(before,{...before,remaining:0},{a:1},"s"),{qty:{},slot:"",changed:true});
});

import {parseBagDraft,restoreBagDraft} from "../lib/order-presentation.ts";
test("PH-050L bag drafts are bounded, non-personal and revalidated on restoration",()=>{
 const drop="11111111-1111-4111-8111-111111111111",item="22222222-2222-4222-8222-222222222222",slot="33333333-3333-4333-8333-333333333333",now=10000000;
 const draft={drop,slot,step:"details",savedAt:now,lines:[{id:item,quantity:2,price_cents:1400}]};
 const raw=JSON.stringify(draft);
 assert.deepEqual(parseBagDraft(raw,now),draft);
 for(const invalid of [{...draft,savedAt:now-7200001},{...draft,savedAt:now+1},{...draft,email:"test@example.invalid"},{...draft,lines:[{...draft.lines[0],quantity:5}]},{...draft,lines:[draft.lines[0],draft.lines[0]]},{...draft,lines:[{...draft.lines[0],price_cents:-1}]}])assert.equal(parseBagDraft(JSON.stringify(invalid),now),null);
 assert.equal(parseBagDraft("not json",now),null);
 const catalog={remaining:4,items:[{id:item,price_cents:1400,remaining:4}],slots:[{id:slot,remaining:4}]};
 assert.deepEqual(restoreBagDraft(draft,catalog),{qty:{[item]:2},slot,changed:false,step:"details"});
 assert.deepEqual(restoreBagDraft(draft,{...catalog,items:[{...catalog.items[0],price_cents:1500}]}),{qty:{},slot:"",changed:true,step:"bag"});
 assert.deepEqual(restoreBagDraft(draft,{...catalog,slots:[{id:slot,remaining:1}]}),{qty:{[item]:1},slot,changed:true,step:"bag"});
});

import {pickupChoices} from "../lib/order-presentation.ts";
test("PH-050M pickup choices group by Central date and respect capacity",()=>{
 const slots=[{id:"later",starts_at:"2026-12-08T06:30:00Z",remaining:4},{id:"earlier",starts_at:"2026-12-08T05:30:00Z",remaining:1},{id:"middle",starts_at:"2026-12-08T06:15:00Z",remaining:2},{id:"invalid",starts_at:"invalid",remaining:9}];
 const groups=pickupChoices(slots,2);
 assert.equal(groups.length,2);
 assert.deepEqual(groups.map(g=>g.choices.map(c=>[c.id,c.available])),[[["earlier",false]],[["middle",true],["later",true]]]);
 assert.match(groups[0].label,/Dec 7/);
 assert.match(groups[1].label,/Dec 8/);
 assert.equal(pickupChoices(slots,0).flatMap(g=>g.choices).some(c=>c.available),false);
});

import {validQueueOffset} from "../lib/owner-dashboard.ts";
test("PH-050N queue paging preserves position and clamps shrinking results",()=>{
 assert.equal(validQueueOffset(50,120,50),50);
 assert.equal(validQueueOffset(100,100,50),50);
 assert.equal(validQueueOffset(100,50,50),0);
 assert.equal(validQueueOffset(20,21,20),20);
 assert.equal(validQueueOffset(20,20,20),0);
 assert.equal(validQueueOffset(37,100,20),20);
 for(const n of [0,-1,NaN])assert.equal(validQueueOffset(50,n,50),0);
 assert.equal(validQueueOffset(-20,100,20),0);
 assert.equal(validQueueOffset(20,100,0),0);
});

import {authConfig,permanentOwnerSandbox,PERMANENT_ORIGIN,sameOrigin,sameOriginForm} from "../lib/owner-auth.ts";
test("permanent owner sandbox is explicitly enabled, isolated, and origin locked",()=>{
 const env={VERCEL_ENV:"production",POTHEAD_PERMANENT_OWNER_SANDBOX:"true",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_URL:"https://yozgttytfcfornpsxcie.supabase.co",POTHEAD_AUTH_ORIGIN:PERMANENT_ORIGIN,POTHEAD_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const cfg=authConfig(env);assert.ok(cfg);assert.equal(permanentOwnerSandbox(env),true);
 for(const patch of [{POTHEAD_PERMANENT_OWNER_SANDBOX:"false"},{POTHEAD_AUTH_ENABLED:"false"},{POTHEAD_AUTH_ORIGIN:PREVIEW_ORIGIN},{POTHEAD_AUTH_PROJECT_REF:"zwosrfdbjmdyieyorryt",POTHEAD_AUTH_URL:"https://zwosrfdbjmdyieyorryt.supabase.co"},{POTHEAD_AUTH_PUBLISHABLE_KEY:"sb_secret_fixture"}])assert.equal(authConfig({...env,...patch}),null);
 const headers={origin:PERMANENT_ORIGIN};
 assert.equal(sameOrigin(cfg,new Request(PERMANENT_ORIGIN+"/api/owner/demo",{headers})),true);
 assert.equal(sameOrigin(cfg,new Request("https://example.com/api/owner/demo",{headers})),false);
 assert.equal(sameOriginForm(cfg,new Request("https://example.com/api/owner/login",{headers})),false);
 assert.equal(stripeTestConfig({...env,POTHEAD_STRIPE_TEST_ENABLED:"true",POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture"}),null);
 assert.equal(sandboxCredentials({...env,POTHEAD_COMMERCE_DB_SECRET:"sb_secret_fixtureOnly1234567890",POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture"}),null);
});

test("PH-050 permanent checkout return URLs preserve legacy Stripe retry payloads",()=>{
 const prior=checkoutParameters(quote);
 const permanent=checkoutParameters(quote,PERMANENT_ORIGIN);
 assert.equal(permanent.get("success_url"),PERMANENT_ORIGIN+"/guest/checkout?checkout=returned");
 assert.equal(permanent.get("cancel_url"),PERMANENT_ORIGIN+"/guest/checkout?checkout=cancelled");
 for(const [k,v] of prior)if(k!=="success_url"&&k!=="cancel_url")assert.equal(permanent.get(k),v);
 assert.equal(checkoutParameters(quote).toString(),prior.toString());
 assert.throws(()=>checkoutParameters(quote,"https://example.com"));
 assert.throws(()=>checkoutParameters({...quote,reservationId:LEGACY_CHECKOUT_RESERVATION},PERMANENT_ORIGIN));
});

import {pickupWorkload,sortOrderQueue} from "../lib/owner-dashboard.ts";
test("operations charts use only active loaded pickup workload and deterministic order sorting",()=>{
 const row=(id,status,quantity,subtotal_cents,pickup)=>({id,drop:"Fictional",status,quantity,subtotal_cents,pickup,items:[]});
 const a="2027-01-09T23:00:00Z",b="2027-01-09T23:20:00Z";
 const orders=[row("a","confirmed",2,2000,a),row("b","ready",1,1000,a),row("c","preparing",4,4000,b),row("d","cancelled",8,8000,b),row("e","collected",2,2000,b)];
 assert.deepEqual(pickupWorkload(orders),[{pickup:"2027-01-09T23:00:00.000Z",orders:2,potatoes:3},{pickup:"2027-01-09T23:20:00.000Z",orders:1,potatoes:4}]);
 assert.deepEqual(sortOrderQueue(orders,"value_desc").map(o=>o.id),["d","c","a","e","b"]);
 assert.equal(orders[0].id,"a");
 assert.equal(pickupWorkload([]).length,0);
});

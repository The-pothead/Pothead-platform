import test from "node:test";
import assert from "node:assert/strict";
import {classifyLegacyResponse,runLegacyPreviewRequest} from "../scripts/legacy-recovery-request.mjs";
const secret="b".repeat(64);
const probe={ok:true,stripeAccountVerified:true,databaseVerified:true,signingSecretConfigured:true,resendTestKeyConfigured:true};
const idle={ok:true,idle:true,notifications:{reminderCount:0,rehearsal:{state:"idle"},testSend:{state:"idle"},smsRehearsal:null,waitlistRehearsal:null,waitlistTestSend:{state:"idle"}}};
const work={ok:true,notifications:idle.notifications,discovery:null,payments:{scheduled:2,completed:2,reviews:0,failed:0},refunds:{processed:0,state:"idle"},audit:{processed:1,decision:"matched"}};
test("legacy supervised runner pins target, rejects redirects, and does not disclose payload",async()=>{
 let calls=0;const result=await runLegacyPreviewRequest({action:"probe",secret,send:async(url,init)=>{
  calls++;assert.equal(url,"https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox");
  assert.equal(init.redirect,"error");assert.equal(init.method,"POST");assert.equal(init.headers["x-pothead-scheduler-key"],secret);assert.deepEqual(JSON.parse(init.body),{action:"probe"});assert.ok(init.signal instanceof AbortSignal);
  return Response.json({...probe,unexpectedSecret:secret});
 }});
 assert.equal(calls,1);assert.deepEqual(result,{outcome:"probe_ok",status:200});assert.ok(!JSON.stringify(result).includes(secret));
});
test("legacy supervised runner blocks invalid credentials and unauthorized ticks",async()=>{
 let calls=0;const send=async()=>{calls++;return Response.json(idle);};
 for(const args of [{action:"tick",secret},{action:"probe",secret:"wrong"},{action:"refund",secret,tickEnabled:true}])assert.equal((await runLegacyPreviewRequest({...args,send})).outcome,"configuration_blocked");
 assert.equal(calls,0);
 assert.equal((await runLegacyPreviewRequest({action:"tick",secret,tickEnabled:true,send})).outcome,"tick_ok");assert.equal(calls,1);
});
test("legacy response contract preserves all enabled notification readiness and exposes review states",()=>{
 assert.equal(classifyLegacyResponse(probe,"probe"),"probe_ok");assert.equal(classifyLegacyResponse({...probe,resendTestKeyConfigured:false},"probe"),"response_review");assert.equal(classifyLegacyResponse({...probe,resendTestKeyConfigured:undefined},"probe"),"response_review");
 assert.equal(classifyLegacyResponse(idle,"tick"),"tick_ok");assert.equal(classifyLegacyResponse(work,"tick"),"tick_ok");
 for(const p of [{...work,audit:{decision:"review"}},{...work,payments:{completed:2,failed:0,reviews:1}},{...work,payments:{completed:3,failed:0,reviews:0}},{...work,refunds:{state:"pending"}},{...work,discovery:"no_match_review"},{...idle,notifications:{...idle.notifications,testSend:{state:"missing_key"}}},{ok:true},{...idle,notifications:{...idle.notifications,reminderCount:-1}}])assert.equal(classifyLegacyResponse(p,"tick"),"response_review");
});
test("legacy runner classifies redirect, oversized, malformed, and uncertain responses without retry",async()=>{
 for(const send of [async()=>{throw Error("private diagnostic");},async()=>new Response("",{status:302}),async()=>new Response("x".repeat(32769)),async()=>new Response("{"),async()=>new Response("",{status:503})]){
  let calls=0;const r=await runLegacyPreviewRequest({action:"probe",secret,send:async(...args)=>{calls++;return send(...args);}});
  assert.equal(r.outcome,"transport_uncertain");assert.equal(calls,1);
 }
 assert.equal((await runLegacyPreviewRequest({action:"probe",secret,send:async()=>new Response("",{status:403})})).outcome,"http_failure");
});

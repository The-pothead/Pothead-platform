import test from "node:test";
import assert from "node:assert/strict";
import {monitorSimulatorTransport,runMonitorSimulator} from "../scripts/customer-recovery-monitor-simulator.mjs";
const now=Date.parse("2026-12-09T14:24:00Z");
const env={POTHEAD_MONITOR_SIMULATOR_ENABLED:"true",POTHEAD_MONITOR_RESEND_TEST_KEY:"re_fixtureOnly1234567890"};
const event={id:"10000000-0000-4000-8000-000000000003",type:"incident",key:"unknown:snapshot_unavailable",createdAt:now};
test("monitor rehearsal requires independent opt-in and never uses existing customer notification key",async()=>{
 for(const e of [{},{...env,POTHEAD_MONITOR_SIMULATOR_ENABLED:"false"},{POTHEAD_MONITOR_SIMULATOR_ENABLED:"true",POTHEAD_RESEND_TEST_API_KEY:env.POTHEAD_MONITOR_RESEND_TEST_KEY}]){
  assert.equal(monitorSimulatorTransport(e),null);
  assert.equal((await runMonitorSimulator(e,()=>assert.fail("unexpected network"))).exitCode,2);
 }
});
test("simulator only sends bounded fixed-recipient payload and retries identical idempotency key",async()=>{
 const calls=[],signal=new AbortController().signal;
 const deliver=monitorSimulatorTransport({...env,POTHEAD_MONITOR_OWNER_EMAIL:"owner@example.invalid"},async(url,init)=>{
  calls.push({url,body:JSON.parse(init.body),id:init.headers["Idempotency-Key"]});
  assert.ok(init.signal instanceof AbortSignal);assert.equal(init.redirect,"error");
  return Response.json({id:"10000000-0000-4000-8000-000000000004"});
 },()=>now+1000);
 assert.deepEqual(await deliver(event,signal),{accepted:true,id:event.id});
 assert.deepEqual(await deliver(event,signal),{accepted:true,id:event.id});
 assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].url,"https://api.resend.com/emails");
 assert.deepEqual(calls[0].body.to,["delivered@resend.dev"]);assert.equal(calls[0].id,"pothead-preview/"+event.id);
 assert.equal((await deliver({...event,key:"unknown:arbitrary_secret"},signal)).accepted,false);assert.equal(calls.length,2);
});
test("simulator rejects stale retry and does not mark uncertain acceptance delivered",async()=>{
 const signal=new AbortController().signal;
 const stale=monitorSimulatorTransport(env,()=>assert.fail("stale retry"),()=>now+20*3600000);
 assert.equal((await stale(event,signal)).accepted,false);
 for(const send of [async()=>new Response(null,{status:429}),async()=>new Response(null,{status:403}),async()=>Response.json({id:"invalid"}),async()=>{throw Error("fixture secret");}]){
  const d=monitorSimulatorTransport(env,send,()=>now);
  assert.deepEqual(await d(event,signal),{accepted:false});
 }
});

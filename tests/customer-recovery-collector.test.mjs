import test from "node:test";
import assert from "node:assert/strict";
import {collectRecoveryHealth} from "../scripts/customer-recovery-collector.mjs";
const now=Date.parse("2026-12-09T07:51:20Z"),t=new Date(now-1000).toISOString();
const env={POTHEAD_MONITOR_PUBLISHABLE_KEY:"sb_publishable_"+"a".repeat(24),POTHEAD_MONITOR_TOKEN:"b".repeat(64)};
const queue={previewOnly:true,checkedAt:t,queued:0,due:0,running:0,expiredLeases:0,review:0,retrying:0,oldestDueSeconds:0,scheduler:"recent",lastSchedulerSuccess:t,recoveryEnabled:true};
const heartbeat={previewOnly:true,checkedAt:t,lastStartedAt:t,lastCompletedAt:t,lastSuccessAt:t,lastOutcome:"ok",unfinished:false};
const ok={queue,heartbeat};
test("collector pins preview endpoint and returns only evaluated health",async()=>{
 const result=await collectRecoveryHealth(env,async(url,init)=>{
  assert.equal(url,"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_monitor_snapshot");
  assert.equal(init.headers.apikey,env.POTHEAD_MONITOR_PUBLISHABLE_KEY);assert.equal(init.headers.Authorization,undefined);assert.deepEqual(JSON.parse(init.body),{p_token:env.POTHEAD_MONITOR_TOKEN});assert.equal(init.redirect,"error");assert.ok(init.signal instanceof AbortSignal);
  return Response.json(ok);
 },()=>now);
 assert.deepEqual(result,{ok:true,level:"normal",reasons:[]});
});
test("collector rejects privileged keys, missing credentials, errors, oversized or inconsistent evidence",async()=>{
 const unknown={ok:false,level:"unknown",reasons:["snapshot_unavailable"]};
 for(const e of [{},{...env,POTHEAD_MONITOR_PUBLISHABLE_KEY:"sb_secret_fixture"},{...env,POTHEAD_MONITOR_TOKEN:"bad"}]){
  let called=false;assert.deepEqual(await collectRecoveryHealth(e,async()=>{called=true;return Response.json(ok);},()=>now),unknown);assert.equal(called,false);
 }
 for(const send of [async()=>{throw Error("PRIVATE_FIXTURE");},async()=>new Response("PRIVATE_FIXTURE",{status:401}),async()=>new Response("a".repeat(8193)),async()=>new Response("bad json"),async()=>Response.json({...ok,heartbeat:{...heartbeat,checkedAt:new Date(now).toISOString()}})])assert.deepEqual(await collectRecoveryHealth(env,send,()=>now),unknown);
});
test("collector distinguishes provider-worker failure from lost monitoring evidence",async()=>{
 const result=await collectRecoveryHealth(env,async()=>Response.json({...ok,heartbeat:{...heartbeat,lastOutcome:"failed"}}),()=>now);
 assert.equal(result.level,"attention");assert.deepEqual(result.reasons,["heartbeat_failed"]);
});

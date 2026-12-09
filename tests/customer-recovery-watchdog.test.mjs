import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {evaluateRecoveryHealth} from "../scripts/customer-recovery-watchdog.mjs";
const now=Date.parse("2026-12-09T06:12:00Z");
const good={previewOnly:true,checkedAt:new Date(now-10000).toISOString(),queued:0,due:0,running:0,expiredLeases:0,review:0,retrying:0,oldestDueSeconds:0,scheduler:"recent",lastSchedulerSuccess:new Date(now-60000).toISOString(),recoveryEnabled:true};
test("watchdog reports normal only with fresh valid dispatch evidence",()=>{
 assert.deepEqual(evaluateRecoveryHealth(good,now),{ok:true,level:"normal",reasons:[]});
 for(const state of ["unknown","disabled","stale","failed"])assert.deepEqual(evaluateRecoveryHealth({...good,scheduler:state},now).reasons,["scheduler_"+state]);
});
test("watchdog separates aggregate queue and recovery warnings",()=>{
 const r=evaluateRecoveryHealth({...good,queued:3,due:2,running:1,expiredLeases:1,review:1,retrying:2,oldestDueSeconds:180,recoveryEnabled:false},now);
 assert.equal(r.level,"attention");assert.deepEqual(r.reasons,["recovery_disabled","overdue_queue","expired_leases","manual_review","repeated_attempts"]);
});
test("watchdog fails closed on missing, stale, contradictory or future evidence",()=>{
 for(const h of [null,{}, {...good,previewOnly:false},{...good,due:1},{...good,queued:-1},{...good,checkedAt:"invalid"},{...good,checkedAt:new Date(now-120001).toISOString()},{...good,checkedAt:new Date(now+31000).toISOString()},{...good,lastSchedulerSuccess:null},{...good,lastSchedulerSuccess:new Date(now-180001).toISOString()}])assert.equal(evaluateRecoveryHealth(h,now).level,"unknown");
});
test("watchdog CLI emits only fixed reason codes and safe exit status",()=>{
 const run=spawnSync(process.execPath,["scripts/customer-recovery-watchdog.mjs"],{input:"not json PRIVATE_FIXTURE",encoding:"utf8"});
 assert.equal(run.status,2);assert.deepEqual(JSON.parse(run.stdout),{ok:false,level:"unknown",reasons:["snapshot_unavailable"]});assert.equal(run.stdout.includes("PRIVATE_FIXTURE"),false);
});

import {customerHeartbeat} from "../lib/customer-recovery-heartbeat.ts";
import {recoveryAlertDecision} from "../scripts/customer-recovery-alert-policy.mjs";
test("heartbeat transport is bounded, preview-only, and ignores telemetry failure",async()=>{
 const calls=[];
 const h=customerHeartbeat("sb_secret_"+"a".repeat(24),async(url,init)=>{calls.push({url,body:JSON.parse(init.body),redirect:init.redirect,signal:init.signal});return Response.json(url.endsWith("_start")?"2":true);});
 const t=await h.start();assert.equal(t,"2");assert.equal(await h.finish(t,true),true);
 assert.equal(calls.length,2);assert.ok(calls.every(c=>c.url.startsWith("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/")&&c.redirect==="error"&&c.signal instanceof AbortSignal));assert.deepEqual(calls[1].body,{p_ticket:"2",p_ok:true});
 const offline=customerHeartbeat("sb_secret_"+"a".repeat(24),async()=>{throw Error("offline");});
 assert.equal(await offline.start(),null);assert.equal(await offline.finish("2",true),false);assert.equal(await offline.finish(null,false),false);
});
test("alert policy deduplicates identical incidents, escalates changed conditions and reports recovery",()=>{
 const bad={ok:false,level:"attention",reasons:["overdue_queue","expired_leases"]},healthy={ok:true,level:"normal",reasons:[]};
 const first=recoveryAlertDecision(bad,null,now);assert.equal(first.event.type,"incident");
 assert.equal(recoveryAlertDecision({...bad,reasons:[...bad.reasons].reverse()},first.next,now+899999).event,null);
 assert.equal(recoveryAlertDecision(bad,first.next,now+900000).event.type,"reminder");
 const changed=recoveryAlertDecision({...bad,reasons:["manual_review"]},first.next,now+1000);assert.equal(changed.event.type,"incident");
 const recovered=recoveryAlertDecision(healthy,changed.next,now+2000);assert.equal(recovered.event.type,"recovered");assert.equal(recoveryAlertDecision(healthy,recovered.next,now+3000).event,null);
 assert.equal(recoveryAlertDecision({ok:true,level:"normal",reasons:["PRIVATE"]},null,now).event.key,"unknown:invalid_snapshot");
});

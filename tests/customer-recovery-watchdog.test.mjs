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

import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runRecoveryMonitorCycle} from "../scripts/customer-recovery-monitor-runner.mjs";
const epoch=Date.parse("2026-12-09T14:19:00Z");
const env={POTHEAD_MONITOR_PUBLISHABLE_KEY:"sb_publishable_"+"a".repeat(24),POTHEAD_MONITOR_TOKEN:"b".repeat(64)};
const snapshot=(now,outcome="ok")=>{
 const t=new Date(now-1000).toISOString();
 return {queue:{previewOnly:true,checkedAt:t,queued:0,due:0,running:0,expiredLeases:0,review:0,retrying:0,oldestDueSeconds:0,scheduler:"recent",lastSchedulerSuccess:t,recoveryEnabled:true},heartbeat:{previewOnly:true,checkedAt:t,lastStartedAt:t,lastCompletedAt:t,lastSuccessAt:t,lastOutcome:outcome,unfinished:false}};
};
async function fixture(t){const directory=await mkdtemp(join(tmpdir(),"ph-runner-"));t.after(()=>rm(directory,{recursive:true,force:true}));return directory;}
const ack=e=>({accepted:true,id:e.id});
test("monitor integrates healthy, outage, reminder, recovery and dedup across persisted runs",{skip:process.platform==="win32"},async t=>{
 const directory=await fixture(t),events=[];
 let now=epoch,offline=false;
 const run=()=>runRecoveryMonitorCycle({env,directory,clock:()=>now,send:async()=>{if(offline)throw Error("fixture secret");return Response.json(snapshot(now));},deliver:async(e,signal)=>{assert.ok(signal instanceof AbortSignal);events.push(e);return ack(e);}});
 assert.equal((await run()).delivery,"idle");
 offline=true;now+=60000;
 let r=await run();assert.equal(r.exitCode,0);assert.equal(r.health.level,"unknown");assert.equal(r.eventType,"incident");
 now+=60000;assert.equal((await run()).delivery,"idle");
 now+=900000;assert.equal((await run()).eventType,"reminder");
 offline=false;now+=60000;assert.equal((await run()).eventType,"recovered");
 now+=60000;assert.equal((await run()).delivery,"idle");
 assert.deepEqual(events.map(e=>e.type),["incident","reminder","recovered"]);
 assert.equal(new Set(events.map(e=>e.id)).size,3);
});
test("monitor transport failure is not success and retries same persisted event",{skip:process.platform==="win32"},async t=>{
 const directory=await fixture(t);let id;
 const base={env,directory,clock:()=>epoch,send:async()=>Response.json(snapshot(epoch,"failed"))};
 let r=await runRecoveryMonitorCycle({...base,deliver:async e=>{id=e.id;throw Error("private fixture");}});
 assert.equal(r.exitCode,2);assert.equal(r.reason,"monitor_delivery_pending");assert.equal(r.health.level,"attention");
 const state=JSON.parse(await readFile(join(directory,"state.json"),"utf8"));assert.equal(state.pending.id,id);assert.equal(state.delivered,null);
 r=await runRecoveryMonitorCycle({...base,deliver:async e=>{assert.equal(e.id,id);return ack(e);}});
 assert.equal(r.eventType,"incident");assert.equal(r.exitCode,0);
});
test("invalid directory, stale lock and broken state surface monitor self-failure",{skip:process.platform==="win32"},async t=>{
 const directory=await fixture(t);
 const base={env,directory,clock:()=>epoch,send:async()=>Response.json(snapshot(epoch)),deliver:()=>assert.fail("unexpected delivery")};
 await chmod(directory,0o755);
 assert.equal((await runRecoveryMonitorCycle(base)).reason,"monitor_directory_invalid");await chmod(directory,0o700);
 await writeFile(join(directory,"runner.lock"),"fixture");
 assert.equal((await runRecoveryMonitorCycle(base)).reason,"monitor_runner_busy");
 await rm(join(directory,"runner.lock"));
 await writeFile(join(directory,"state.json"),"invalid");
 const r=await runRecoveryMonitorCycle(base);assert.equal(r.reason,"monitor_outbox_unavailable");assert.equal(r.exitCode,2);
});
test("monitor delivery deadline leaves event pending",{skip:process.platform==="win32"},async t=>{
 const directory=await fixture(t);
 const keepAlive=setInterval(()=>{},1000);
 try{
 const r=await runRecoveryMonitorCycle({env,directory,clock:()=>epoch,send:async()=>Response.json(snapshot(epoch,"failed")),deliveryDeadlineMs:10,deliver:()=>new Promise(()=>{})});
 assert.equal(r.reason,"monitor_delivery_pending");assert.equal(r.exitCode,2);
 }finally{clearInterval(keepAlive);}
});

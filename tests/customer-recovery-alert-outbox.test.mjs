import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runRecoveryAlertOutbox} from "../scripts/customer-recovery-alert-outbox.mjs";
const bad={ok:false,level:"attention",reasons:["heartbeat_failed"]},good={ok:true,level:"normal",reasons:[]};
const epoch=Date.parse("2026-12-09T07:51:20Z");
async function fixture(t){const directory=await mkdtemp(join(tmpdir(),"ph-alert-"));t.after(()=>rm(directory,{recursive:true,force:true}));return directory;}
const accepted=e=>({accepted:true,id:e.id});
test("outbox persists before transport and retries same event id after uncertain response",async t=>{
 const directory=await fixture(t);let id;
 const first=await runRecoveryAlertOutbox({directory,result:bad,clock:()=>epoch,deliver:async e=>{id=e.id;const s=JSON.parse(await readFile(join(directory,"state.json"),"utf8"));assert.equal(s.pending.id,id);assert.equal(s.delivered,null);throw Error("lost acknowledgement");}});
 assert.equal(first.status,"pending");assert.ok(id);
 const second=await runRecoveryAlertOutbox({directory,result:bad,clock:()=>epoch+1000,deliver:async e=>{assert.equal(e.id,id);return accepted(e);}});
 assert.deepEqual(second,{status:"delivered",type:"incident"});
 const state=JSON.parse(await readFile(join(directory,"state.json"),"utf8"));assert.equal(state.pending,null);assert.equal(state.delivered.deliveredAt,epoch+1000);
 assert.deepEqual(await runRecoveryAlertOutbox({directory,result:bad,clock:()=>epoch+2000,deliver:()=>{assert.fail("duplicate");}}),{status:"idle"});
});
test("outbox rejects wrong acknowledgement and sends recovery only after incident acknowledged",async t=>{
 const directory=await fixture(t);let id;
 assert.equal((await runRecoveryAlertOutbox({directory,result:bad,clock:()=>epoch,deliver:e=>{id=e.id;return {accepted:true,id:"wrong"};}})).status,"pending");
 assert.deepEqual(await runRecoveryAlertOutbox({directory,result:good,clock:()=>epoch+1000,deliver:e=>{assert.equal(e.id,id);assert.equal(e.type,"incident");return accepted(e);}}),{status:"delivered",type:"incident"});
 assert.deepEqual(await runRecoveryAlertOutbox({directory,result:good,clock:()=>epoch+2000,deliver:e=>{assert.notEqual(e.id,id);assert.equal(e.type,"recovered");return accepted(e);}}),{status:"delivered",type:"recovered"});
});
test("outbox serializes local runners and fails closed on corrupt state",async t=>{
 const directory=await fixture(t);let release,entered;
 const waiting=new Promise(r=>{entered=r;}),hold=new Promise(r=>{release=r;});
 const first=runRecoveryAlertOutbox({directory,result:bad,clock:()=>epoch,deliver:async e=>{entered();await hold;return accepted(e);}});
 await waiting;
 try{assert.deepEqual(await runRecoveryAlertOutbox({directory,result:bad,clock:()=>epoch,deliver:()=>{assert.fail("parallel delivery");}}),{status:"busy"});}finally{release();}
 await first;
 await writeFile(join(directory,"state.json"),"corrupt");
 await assert.rejects(runRecoveryAlertOutbox({directory,result:good,clock:()=>epoch+1000,deliver:()=>{assert.fail("corrupt state");}}),/PH_ALERT_STATE_INVALID/);
});

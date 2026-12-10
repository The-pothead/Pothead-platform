import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,stat,rm,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {prepareMonitorCredential} from "../scripts/customer-recovery-monitor-credential.mjs";
import {monitorCanary} from "../scripts/customer-recovery-monitor-canary.mjs";
test("credential helper creates private file and returns only digest and expiry",{skip:process.platform==="win32"},async t=>{
 const dir=await mkdtemp(join(tmpdir(),"ph-monitor-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,"monitor.env"),now=Date.parse("2026-12-09T14:19:00Z");
 const r=await prepareMonitorCredential(path,now);
 const token=(await readFile(path,"utf8")).trim().split("=")[1];
 assert.match(token,/^[a-f0-9]{64}$/);assert.equal(r.tokenDigest,createHash("sha256").update(token).digest("hex"));
 assert.equal(r.expiresAt,"2026-12-16T14:19:00.000Z");assert.equal((await stat(path)).mode&0o777,0o600);
 assert.equal(JSON.stringify(r).includes(token),false);
 await assert.rejects(prepareMonitorCredential(path,now));
 await chmod(dir,0o755);await assert.rejects(prepareMonitorCredential(join(dir,"other.env"),now),/PH_PRIVATE_DIRECTORY_REQUIRED/);
});
test("negative canary uses disposable marker and exact denial response",async()=>{
 const env={POTHEAD_MONITOR_PUBLISHABLE_KEY:"sb_publishable_"+"a".repeat(24)};
 let marker;
 const r=await monitorCanary(env,async(url,init)=>{
  assert.equal(url,"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_monitor_snapshot");
  assert.equal(init.redirect,"error");marker=JSON.parse(init.body).p_token;assert.match(marker,/^[a-f0-9]{64}$/);
  return Response.json({code:"P0001",message:"PH_MONITOR_DENIED"},{status:400});
 });
 assert.equal(r.status,"denied");assert.equal(r.marker,marker);
 assert.equal((await monitorCanary(env,async()=>Response.json({secret:"fixture"}))).status,"unexpected_success");
 assert.equal((await monitorCanary(env,async()=>Response.json({code:"OTHER"},{status:400}))).status,"unverified");
 assert.deepEqual(await monitorCanary({},()=>assert.fail("request without key")),{status:"unavailable"});
});

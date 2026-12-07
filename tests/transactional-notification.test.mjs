import test from "node:test";
import assert from "node:assert/strict";
import {renderNotification} from "../lib/transactional-notification.ts";
const q={kind:"order_confirmed",orderId:"10000000-0000-4000-8000-000000000001",orderStatus:"confirmed",grossCents:1500,pickupStartsAt:"2027-01-05T18:00:00Z",pickupEndsAt:"2027-01-05T18:20:00Z",location:"Test pickup location",items:[{name:"The Hotbox",quantity:1,unitCents:1500}]};
const now=Date.parse("2027-01-05T16:00:00Z");
test("confirmation uses trusted item amount and Chicago pickup window",()=>{
 const r=renderNotification(q,now);
 assert.match(r.text,/Paid: \$15\.00/);
 assert.match(r.text,/12:00 PM CST/);
 assert.match(r.text,/The Hotbox/);
 assert.equal(r.version,1);
});
test("stale fulfillment messages suppressed",()=>{
 for(const orderStatus of ["collected","cancelled"])for(const kind of ["order_confirmed","pickup_ready","pickup_reminder"])assert.equal(renderNotification({...q,kind,orderStatus},now),null);
 assert.equal(renderNotification({...q,kind:"pickup_ready"},now),null);
 assert.equal(renderNotification({...q,kind:"pickup_reminder"},Date.parse(q.pickupStartsAt)),null);
 assert.equal(renderNotification({...q,kind:"pickup_reminder",orderStatus:"ready"},now),null);
 assert.equal(renderNotification({...q,kind:"pickup_ready",orderStatus:"ready"},Date.parse(q.pickupEndsAt)),null);
 assert.match(renderNotification({...q,kind:"pickup_ready",orderStatus:"ready"},now).subject,/ready/);
});
test("verified refund only; cancellation is a separate fact",()=>{
 const refund={requestId:"10000000-0000-4000-8000-000000000002",amountCents:100,status:"succeeded"};
 assert.match(renderNotification({...q,kind:"refund_succeeded",refund},now).text,/\$1\.00/);
 assert.throws(()=>renderNotification({...q,kind:"refund_succeeded",refund:{...refund,status:"pending"}},now));
 assert.throws(()=>renderNotification({...q,kind:"refund_succeeded",refund:{...refund,amountCents:1501}},now));
 assert.equal(renderNotification({...q,kind:"order_cancelled"},now),null);
 assert.match(renderNotification({...q,kind:"order_cancelled",orderStatus:"cancelled"},now).text,/verified refund will be communicated separately/);
});
test("invalid amounts, injection and ambiguous timezone fail closed",()=>{
 for(const change of [{grossCents:1499},{location:"bad\nBcc: x"},{pickupStartsAt:"2027-01-05T18:00:00"},{items:[{name:"Bad\rName",quantity:1,unitCents:1500}]}])assert.throws(()=>renderNotification({...q,...change},now));
});

import {runNotificationRehearsal,notificationRehearsalStore} from "../lib/notification-rehearsal.ts";
test("rehearsal records a digest only and never calls a mail transport",async()=>{
 const job={intentId:"intent-fixture",lease:"lease-fixture",quote:q};
 const results=[];
 const store={schedule:async()=>1,claim:async()=>job,finish:async(j,r)=>{assert.equal(j,job);results.push(r);return {state:r.decision};},fail:async()=>{throw Error("unexpected fail");}};
 const r=await runNotificationRehearsal(store,()=>now);
 assert.deepEqual(r,{scheduled:1,processed:1,state:"rendered"});
 assert.match(results[0].digest,/^[a-f0-9]{64}$/);
 assert.deepEqual(Object.keys(results[0]).sort(),["decision","digest","version"]);
 await runNotificationRehearsal(store,()=>now);
 assert.deepEqual(results[0],results[1]);
 job.quote={...q,orderStatus:"cancelled"};
 await runNotificationRehearsal(store,()=>now);
 assert.deepEqual(results[2],{decision:"suppressed",version:1,digest:null});
});
test("render errors use leased failure path; no guessed success",async()=>{
 const job={intentId:"intent-fixture",lease:"lease-fixture",quote:{...q,grossCents:1}};
 const store={schedule:async()=>1,claim:async()=>job,finish:async()=>{throw Error("unexpected finish");},fail:async(j)=>{assert.equal(j,job);return {state:"queued"};}};
 assert.deepEqual(await runNotificationRehearsal(store,()=>now),{scheduled:1,processed:1,state:"queued"});
});
test("rehearsal transport pinned to preview and never accepts arbitrary destinations",async()=>{
 const calls=[];
 const store=notificationRehearsalStore("sb_secret_fixtureOnly1234567890",async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json(0);});
 await store.schedule();
 assert.deepEqual(calls,[{url:"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_notification_rehearsal_worker",body:{p_action:"schedule",p_payload:{}}}]);
 assert.throws(()=>notificationRehearsalStore("sb_publishable_fixture"));
});

import {parseCheckoutContact} from "../lib/checkout-contact.ts";
test("guest contact requirements and vehicle validation",()=>{
 const c={firstName:" Test ",lastName:"",email:"guest@example.invalid",phone:"(903) 555-0123",vehicleMake:" Ford ",vehicleModel:"F-150",vehicleColor:"White",emailMarketingOptIn:false};
 assert.equal(parseCheckoutContact(c).phone,"+19035550123");
 assert.equal(parseCheckoutContact(c).firstName,"Test");
 assert.equal(parseCheckoutContact(c).vehicleMake,"Ford");
 assert.equal(parseCheckoutContact(c).emailMarketingOptIn,false);
 for(const key of ["firstName","email","phone","vehicleMake","vehicleModel","vehicleColor"])assert.throws(()=>parseCheckoutContact({...c,[key]:""}));
 assert.throws(()=>parseCheckoutContact({...c,email:"x@y"}));
 assert.throws(()=>parseCheckoutContact({...c,phone:"12345"}));
 assert.throws(()=>parseCheckoutContact({...c,vehicleModel:"x\nHeader"}));
 assert.throws(()=>parseCheckoutContact({...c,emailMarketingOptIn:"true"}));
 assert.throws(()=>parseCheckoutContact({...c,unapprovedField:"x"}));
});

import {sandboxEmail,submitSandboxEmail} from "../lib/resend-sandbox.ts";
import {runNotificationTestSend} from "../lib/notification-test-send.ts";
test("Resend simulator transport is fixed recipient and exact bounded idempotency",async()=>{
 const key="re_fixtureOnly1234567890",id="10000000-0000-4000-8000-000000000003",provider="10000000-0000-4000-8000-000000000004",payload=sandboxEmail("Fixture","Message"),calls=[];
 const send=async(url,init)=>{calls.push({url,idempotency:init.headers["Idempotency-Key"],body:init.body});return Response.json({id:provider});};
 assert.deepEqual(await submitSandboxEmail(key,id,payload,now,now,send),{state:"accepted",providerId:provider});
 assert.deepEqual(await submitSandboxEmail(key,id,payload,now,now+1000,send),{state:"accepted",providerId:provider});
 assert.deepEqual(calls[0],calls[1]);
 assert.equal(calls[0].url,"https://api.resend.com/emails");
 assert.equal(calls[0].idempotency,"pothead-preview/"+id);
 assert.equal((await submitSandboxEmail(key,id,{...payload,to:["other@example.invalid"]},now,now,send)).state,"review");
 assert.equal((await submitSandboxEmail(key,id,payload,now,now+20*3600000,send)).state,"review");
 assert.equal(calls.length,2);
 assert.equal((await submitSandboxEmail(key,id,payload,now,now,async()=>new Response("",{status:429}))).state,"retry");
 assert.equal((await submitSandboxEmail(key,id,payload,now,now,async()=>new Response("",{status:403}))).state,"review");
 assert.equal((await submitSandboxEmail(key,id,payload,now,now,async()=>{throw Error("lost response");})).state,"retry");
});
test("no provider request before persisted authorization",async()=>{
 const job={intentId:"10000000-0000-4000-8000-000000000003",lease:"fixture",quote:{...q,testRecipient:"delivered@resend.dev"},payload:null,firstSubmitAt:null};
 const store={schedule:async()=>1,claim:async()=>job,authorize:async()=>null,finish:async()=>{throw Error("unexpected finish");}};
 let sent=0;
 const r=await runNotificationTestSend("re_fixtureOnly1234567890",store,async()=>{sent++;throw Error("unexpected send");},()=>now);
 assert.equal(r.state,"deferred");assert.equal(sent,0);
});

import {edgeCommerce} from "../lib/edge-commerce.ts";
test("notification scheduler capabilities are separate; disabled send cannot call Resend",async()=>{
 const env={SUPABASE_URL:"https://yozgttytfcfornpsxcie.supabase.co",SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixtureOnly_1234567890"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_STRIPE_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_RESEND_TEST_API_KEY:"re_fixtureOnly1234567890"};
 const request=()=>new Request("https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox",{method:"POST",headers:{"x-pothead-scheduler-key":"a".repeat(64)},body:'{"action":"tick"}'});
 const calls=[];
 const send=async(url,init)=>{
  calls.push(url);const b=JSON.parse(init.body);
  if(url.endsWith("pothead_edge_authorize"))return Response.json(b.p_action==="tick"||b.p_action==="notification_rehearsal");
  if(url.endsWith("pothead_unknown_creation_worker"))return Response.json(null);
  if(url.endsWith("pothead_notification_rehearsal_worker"))return Response.json(b.p_action==="schedule"?0:null);
  throw Error("unexpected transport");
 };
 const r=await edgeCommerce(request(),env,send,()=>Math.floor(now/1000));
 assert.equal(r.status,200);
 const b=await r.json();
 assert.equal(b.notifications.rehearsal.state,"idle");
 assert.equal(b.notifications.testSend,null);
 assert.ok(calls.every(u=>!u.includes("api.resend.com")));
});

import {createHmac} from "node:crypto";
import {verifyResendEvent,resendWebhook} from "../lib/resend-webhook.ts";
test("signed Resend webhook verifies raw bytes, timestamp, destination and persists minimal evidence",async()=>{
 const sec=Buffer.from("fixture-signing-secret-32-bytes!!"),secret="whsec_"+sec.toString("base64"),id="msg_fixture",stamp=String(Math.floor(now/1000)),pid="10000000-0000-4000-8000-000000000004";
 const event={type:"email.delivered",created_at:new Date(now).toISOString(),data:{email_id:pid,from:"The Pothead <onboarding@resend.dev>",to:["delivered@resend.dev"],subject:"[SANDBOX] Fixture",unused:"never persisted"}};
 const raw=Buffer.from(JSON.stringify(event));
 const headers=new Headers({"svix-id":id,"svix-timestamp":stamp,"svix-signature":"v1,"+createHmac("sha256",sec).update(id+"."+stamp+".").update(raw).digest("base64")});
 const expected={p_event:id,p_provider:pid,p_kind:"email.delivered",p_occurred:event.created_at};
 assert.deepEqual(verifyResendEvent(raw,headers,secret,Number(stamp)),expected);
 assert.throws(()=>verifyResendEvent(Buffer.concat([raw,Buffer.from(" ")]),headers,secret,Number(stamp)));
 assert.throws(()=>verifyResendEvent(raw,headers,secret,Number(stamp)+301));
 const env={SUPABASE_URL:"https://yozgttytfcfornpsxcie.supabase.co",SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixtureOnly_1234567890"}),POTHEAD_RESEND_TEST_WEBHOOK_SECRET:secret};
 const calls=[];
 const send=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json("recorded");};
 const req=()=>new Request("https://example.invalid",{method:"POST",headers,body:raw});
 assert.equal((await resendWebhook(req(),env,send,()=>Number(stamp))).status,200);
 assert.deepEqual(calls,[{url:"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_record_notification_provider_event",body:expected}]);
 assert.equal((await resendWebhook(req(),{...env,SUPABASE_URL:"https://production.invalid"},send,()=>Number(stamp))).status,503);
 assert.equal((await resendWebhook(req(),env,async()=>Response.json({}, {status:500}),()=>Number(stamp))).status,503);
 const foreign=Buffer.from(JSON.stringify({...event,data:{...event.data,to:["other@example.invalid"]}}));
 const foreignHeaders=new Headers(headers);foreignHeaders.set("svix-signature","v1,"+createHmac("sha256",sec).update(id+"."+stamp+".").update(foreign).digest("base64"));
 assert.equal(verifyResendEvent(foreign,foreignHeaders,secret,Number(stamp)),null);
});

test("bounce simulator is supported without allowing arbitrary destinations",async()=>{
 const id="10000000-0000-4000-8000-000000000003",key="re_fixtureOnly1234567890",pid="10000000-0000-4000-8000-000000000004";
 const payload=sandboxEmail("Fixture","Message","bounced@resend.dev");
 assert.deepEqual(payload.to,["bounced@resend.dev"]);
 assert.throws(()=>sandboxEmail("Fixture","Message","arbitrary@example.invalid"));
 assert.equal((await submitSandboxEmail(key,id,payload,now,now,async(url,init)=>{assert.deepEqual(JSON.parse(init.body).to,["bounced@resend.dev"]);return Response.json({id:pid});})).state,"accepted");
 const sec=Buffer.from("fixture-signing-secret-32-bytes!!"),stamp=String(Math.floor(now/1000)),eventId="msg_bounce_fixture";
 const raw=Buffer.from(JSON.stringify({type:"email.bounced",created_at:new Date(now).toISOString(),data:{email_id:pid,from:"onboarding@resend.dev",to:["bounced@resend.dev"],subject:"[SANDBOX] Fixture"}}));
 const headers=new Headers({"svix-id":eventId,"svix-timestamp":stamp,"svix-signature":"v1,"+createHmac("sha256",sec).update(eventId+"."+stamp+".").update(raw).digest("base64")});
 assert.equal(verifyResendEvent(raw,headers,"whsec_"+sec.toString("base64"),Number(stamp)).p_kind,"email.bounced");
});

test("SMS order consent is explicit, optional and separate from marketing",()=>{
 const c={firstName:"Test",lastName:"",email:"guest@example.invalid",phone:"9035550123",vehicleMake:"Ford",vehicleModel:"F-150",vehicleColor:"White",emailMarketingOptIn:false};
 assert.equal(parseCheckoutContact(c).smsOrderOptIn,false);
 assert.equal(parseCheckoutContact({...c,emailMarketingOptIn:true}).smsOrderOptIn,false);
 assert.equal(parseCheckoutContact({...c,smsOrderOptIn:true}).smsOrderOptIn,true);
 assert.equal(parseCheckoutContact({...c,smsOrderOptIn:true}).emailMarketingOptIn,false);
 for(const value of ["true",1,null,undefined])assert.throws(()=>parseCheckoutContact({...c,smsOrderOptIn:value}));
 assert.throws(()=>parseCheckoutContact({...c,smsMarketingOptIn:true}));
});

import {renderSmsRehearsal} from "../lib/sms-template.ts";
import {runSmsRehearsal,smsRehearsalStore} from "../lib/sms-rehearsal.ts";
test("SMS lifecycle rehearsal renders compact messages and suppresses stale notices",()=>{
 const base={orderId:"10000000-0000-4000-8000-000000000001",orderStatus:"confirmed",grossCents:1500,pickupStartsAt:"2027-01-05T18:00:00Z",pickupEndsAt:"2027-01-05T18:20:00Z",location:"Test pickup",items:[{name:"Test",quantity:1,unitCents:1500}]};
 const now=Date.parse("2027-01-05T17:30:00Z");
 for(const quote of [{...base,kind:"order_confirmed"},{...base,kind:"pickup_reminder"},{...base,kind:"pickup_ready",orderStatus:"ready"},{...base,kind:"order_cancelled",orderStatus:"cancelled"},{...base,kind:"refund_succeeded",refund:{requestId:"10000000-0000-4000-8000-000000000002",amountCents:100,status:"succeeded"}}]){
  const m=renderSmsRehearsal(quote,now);assert.ok(m);assert.match(m.text,/^The Pothead:/);assert.match(m.text,/Reply STOP/);assert.ok(m.text.length<=320);assert.ok(!m.text.includes(base.orderId));
 }
 assert.equal(renderSmsRehearsal({...base,kind:"pickup_reminder",orderStatus:"ready"},now),null);
 assert.equal(renderSmsRehearsal({...base,kind:"pickup_reminder"},Date.parse(base.pickupStartsAt)),null);
});
test("SMS rehearsal has no phone, provider, or send operation",async()=>{
 const q={kind:"order_confirmed",orderId:"10000000-0000-4000-8000-000000000001",orderStatus:"confirmed",grossCents:1000,pickupStartsAt:"2027-01-05T18:00:00Z",pickupEndsAt:"2027-01-05T18:20:00Z",location:"Test pickup",items:[{name:"Test",quantity:1,unitCents:1000}]};
 let result;
 const store={schedule:async()=>1,claim:async()=>({intentId:"test",lease:"test",quote:q}),finish:async(j,r)=>{result=r;return {state:"rendered"};},fail:async()=>{throw Error("unexpected");}};
 assert.equal((await runSmsRehearsal(store,()=>Date.parse("2027-01-05T17:30:00Z"))).state,"rendered");
 assert.deepEqual(Object.keys(result).sort(),["decision","digest","version"]);assert.match(result.digest,/^[0-9a-f]{64}$/);
 assert.throws(()=>smsRehearsalStore("invalid"));
});

import {twilioTestDiagnostic} from "../lib/twilio-test-diagnostic.ts";
test("isolated Twilio diagnostic uses only fixed synthetic destinations, not customer contacts",async()=>{
 const credentials={accountSid:"AC"+"a".repeat(32),authToken:"b".repeat(32)},messageSid="SM"+"c".repeat(32),calls=[];
 const provider=async(url,init)=>{
  const fields=new URLSearchParams(init.body);calls.push({url,from:fields.get("From"),to:fields.get("To"),keys:[...fields.keys()].sort()});
  assert.equal(init.redirect,"error");
  if(fields.get("To")==="+15005550001")return Response.json({code:21211},{status:400});
  if(fields.get("To")==="+15005550002")return Response.json({code:21612},{status:400});
  return Response.json({sid:messageSid,account_sid:credentials.accountSid,from:"+15005550006",to:fields.get("To"),status:"queued"});
 };
 assert.deepEqual(await twilioTestDiagnostic(credentials,"success",provider),{state:"simulated_accepted",messageSid});
 assert.deepEqual(await twilioTestDiagnostic(credentials,"invalid",provider),{state:"simulated_rejected",code:21211});
 assert.deepEqual(await twilioTestDiagnostic(credentials,"unroutable",provider),{state:"simulated_rejected",code:21612});
 assert.equal((await twilioTestDiagnostic(credentials,"+19035550000",provider)).state,"review");
 assert.equal((await twilioTestDiagnostic({...credentials,accountSid:"invalid"},"success",provider)).state,"review");
 assert.equal(calls.length,3);
 assert.ok(calls.every(c=>c.url==="https://api.twilio.com/2010-04-01/Accounts/"+credentials.accountSid+"/Messages.json"&&c.from==="+15005550006"&&c.keys.join(",")==="Body,From,To"));
 assert.equal(calls[0].to,"+19035550123");
 assert.equal((await twilioTestDiagnostic(credentials,"success",async()=>{throw Error("network");})).state,"review");
 assert.equal((await twilioTestDiagnostic(credentials,"success",async()=>Response.json({sid:messageSid,account_sid:"AC"+"d".repeat(32),from:"+15005550006",to:"+19035550123",status:"queued"}))).state,"review");
});

import {runWaitlistTestSend} from "../lib/waitlist-test-send.ts";
test("waitlist simulator validates exact destination and payload before provider submit",async()=>{
 const id="10000000-0000-4000-8000-000000000099",pid="10000000-0000-4000-8000-000000000098",now=Date.parse("2027-01-05T17:30:00Z");
 let sends=0,finished,permit=true,recipient="delivered@resend.dev",tamper=false;
 const store={schedule:async()=>1,claim:async()=>({intentId:id,lease:id,quote:{testRecipient:recipient,entryId:id}}),authorize:async(j,p)=>permit?{payload:tamper?{...p,to:["bounced@resend.dev"]}:p,firstSubmitAt:new Date(now).toISOString()}:null,finish:async(j,r)=>{finished=r;return {state:r.state};}};
 const send=async(url,init)=>{sends++;assert.equal(url,"https://api.resend.com/emails");assert.deepEqual(JSON.parse(init.body).to,["delivered@resend.dev"]);assert.equal(init.headers["Idempotency-Key"],"pothead-preview/"+id);return Response.json({id:pid});};
 const key="re_"+"a".repeat(32);
 assert.equal((await runWaitlistTestSend(key,store,send,()=>now)).state,"accepted");assert.equal(finished.providerId,pid);
 permit=false;assert.equal((await runWaitlistTestSend(key,store,send,()=>now)).state,"deferred");
 permit=true;tamper=true;assert.equal((await runWaitlistTestSend(key,store,send,()=>now)).state,"review");
 tamper=false;recipient="bounced@resend.dev";assert.equal((await runWaitlistTestSend(key,store,send,()=>now)).state,"review");assert.equal(sends,1);
});

import {parsePickupVehicle} from "../lib/checkout-contact.ts";
test("vehicle corrections accept only normalized make/model/color",()=>{
 const v={vehicleMake:" Honda ",vehicleModel:"Civic",vehicleColor:"Black"};
 assert.deepEqual(parsePickupVehicle(v),{vehicleMake:"Honda",vehicleModel:"Civic",vehicleColor:"Black"});
 for(const x of [{...v,phone:"123"},{...v,vehicleModel:""},{...v,vehicleColor:"\nblack"},{...v,vehicleMake:"x".repeat(61)},{...v,vehicleModel:null}])assert.throws(()=>parsePickupVehicle(x));
});

import {guestCookie,guestRequestCode,readGuestCookie,sessionTag,GUEST_COOKIE} from "../lib/browser-checkout.ts";
test("automatic checkout cookie is host-only, HttpOnly, secure and rejects mismatched session bindings",()=>{
 const code="a".repeat(64),other="b".repeat(64),tag=sessionTag(code),cookie=guestCookie(code);
 assert.match(cookie,/^__Host-pothead-checkout=/);assert.match(cookie,/Path=\//);assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Lax/);assert.doesNotMatch(cookie,/Domain=/);
 const req=new Request("https://example.invalid",{headers:{cookie:GUEST_COOKIE+"="+code,"X-Pothead-Session":tag}});
 assert.equal(readGuestCookie(req),code);assert.equal(guestRequestCode(req,{action:"status"}),code);assert.equal(guestRequestCode(req,{code:other}),null);
 const stale=new Request("https://example.invalid",{headers:{cookie:GUEST_COOKIE+"="+other,"X-Pothead-Session":tag}});
 assert.equal(guestRequestCode(stale,{action:"status"}),null);
 assert.equal(guestRequestCode(new Request("https://example.invalid",{headers:{"X-Pothead-Session":tag}}),{action:"status"}),null);
 assert.equal(guestRequestCode(new Request("https://example.invalid"),{code}),code);
});

import {orderPresentation,paymentPresentation,pickupWindow} from "../lib/order-presentation.ts";
test("receipt progress reflects verified status only and never advances cancelled or unknown orders",()=>{
 for(const [i,s] of ["confirmed","preparing","ready","collected"].entries()){const p=orderPresentation(s);assert.equal(p.index,i);assert.equal(p.active,i<3);}
 for(const s of ["cancelled","held","unknown",""]){assert.equal(orderPresentation(s).index,-1);assert.equal(orderPresentation(s).active,false);}
});
test("payment review blocks resume, unknown and released states do not imply payment success",()=>{
 assert.equal(paymentPresentation("held",false).resume,true);
 for(const s of ["held","converted","released",""]){assert.equal(paymentPresentation(s,true).resume,false);}
 for(const s of ["converted","released",""]){assert.equal(paymentPresentation(s,false).resume,false);}
});
test("pickup window uses Chicago timezone including overnight and invalid intervals",()=>{
 assert.deepEqual(pickupWindow("2026-12-10T23:00:00Z","2026-12-10T23:20:00Z"),{day:"Thursday, Dec 10, 2026",time:"5:00 PM CST – 5:20 PM CST"});
 assert.match(pickupWindow("2026-12-11T05:50:00Z","2026-12-11T06:10:00Z").time,/Dec 10.*Dec 11/);
 assert.equal(pickupWindow("bad","bad"),null);
 assert.equal(pickupWindow("2026-12-10T23:20:00Z","2026-12-10T23:00:00Z"),null);
});

import {newRecoveryCredential,recoveryDigest,receiptRecoveryLink} from "../lib/receipt-recovery.ts";
test("recovery credentials are random, purpose separated, and omitted from HTTP paths",()=>{
 const a=newRecoveryCredential("challenge"),b=newRecoveryCredential("receipt");
 assert.match(a.token,/^[a-f0-9]{64}$/);assert.match(b.token,/^[a-f0-9]{64}$/);
 assert.notEqual(a.token,b.token);assert.notEqual(a.token,a.digest);
 assert.notEqual(recoveryDigest(a.token,"receipt"),a.digest);
 assert.equal(recoveryDigest(a.token,"challenge"),a.digest);
 const url=new URL(receiptRecoveryLink(a.token));
 assert.equal(url.pathname,"/guest/recover");assert.equal(url.search,"");assert.equal(url.hash,"#token="+a.token);
 assert.equal(url.origin,"https://the-pothead-git-ph-011-application-foundation-v-and-l.vercel.app");
 assert.throws(()=>receiptRecoveryLink("bad"));assert.throws(()=>recoveryDigest(a.token,"other"));
});

import {RECOVERY_COOKIE,readRecoveryCookie,recoveryCookie} from "../lib/receipt-recovery.ts";
import {receiptRecoveryRpc} from "../lib/commerce-transport.ts";
test("recovery cookie is separate from checkout and only stored as host-only secure HTTP-only session",()=>{
 const {token}=newRecoveryCredential("receipt");
 const cookie=recoveryCookie(token);
 assert.match(cookie,/^__Host-pothead-receipt=/);assert.match(cookie,/Max-Age=604800/);assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);assert.doesNotMatch(cookie,/Domain=/);
 const req=new Request("https://example.invalid",{headers:{cookie:RECOVERY_COOKIE+"="+token}});
 assert.equal(readRecoveryCookie(req),token);assert.equal(readGuestCookie(req),null);
 assert.equal(readRecoveryCookie(new Request("https://example.invalid",{headers:{cookie:RECOVERY_COOKIE+"="+token+"; "+RECOVERY_COOKIE+"="+token}})),null);
 assert.match(recoveryCookie(null),/Max-Age=0/);
});
test("receipt recovery transport sends only purpose-separated digests to fixed preview RPC",async()=>{
 const challenge=newRecoveryCredential("challenge"),session=newRecoveryCredential("receipt"),calls=[];
 const send=async(url,init)=>{calls.push({url,body:JSON.parse(init.body),cache:init.cache,redirect:init.redirect});return Response.json(true);};
 const key="sb_secret_fixtureOnly_1234567890";
 assert.equal(await receiptRecoveryRpc(key,"redeem",challenge.digest,session.digest,send),true);
 assert.equal(await receiptRecoveryRpc(key,"read",session.digest,undefined,send),true);
 assert.deepEqual(calls[0].body,{p_digest:challenge.digest,p_session_digest:session.digest});
 assert.deepEqual(calls[1].body,{p_session_digest:session.digest});
 assert.ok(calls[0].url.endsWith("/rpc/pothead_redeem_receipt_recovery"));assert.ok(calls[1].url.endsWith("/rpc/pothead_read_recovered_receipt"));
 assert.ok(calls.every(c=>c.cache==="no-store"&&c.redirect==="error"));
 await assert.rejects(()=>receiptRecoveryRpc("bad","read",session.digest,undefined,send));
 await assert.rejects(()=>receiptRecoveryRpc(key,"redeem",challenge.digest,undefined,send));
 assert.equal(calls.length,2);
});

import {prepareFictionalRecovery} from "../lib/commerce-transport.ts";
test("recovery rehearsal preparation permits fictional contacts only and transmits digest not bearer token",async()=>{
 const key="sb_secret_fixtureOnly_1234567890",order="033d0000-0000-4000-8000-000000000001",credential=newRecoveryCredential("challenge"),calls=[];
 const send=async(url,init)=>{calls.push({url,body:JSON.parse(init.body),cache:init.cache});return Response.json(true);};
 assert.equal(await prepareFictionalRecovery(key,order,"test@example.invalid",credential.digest,send),true);
 assert.deepEqual(calls[0].body,{p_order:order,p_email:"test@example.invalid",p_digest:credential.digest});
 assert.ok(calls[0].url.endsWith("/rpc/pothead_prepare_receipt_recovery"));assert.equal(calls[0].cache,"no-store");
 for(const email of ["delivered@resend.dev","test@example.com","test@example.invalid.evil.test","test@example.invalid\n"])await assert.rejects(()=>prepareFictionalRecovery(key,order,email,credential.digest,send));
 await assert.rejects(()=>prepareFictionalRecovery(key,"bad","test@example.invalid",credential.digest,send));
 assert.equal(calls.length,1);
});

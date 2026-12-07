// PH-041D: isolated Twilio test-credential diagnostic, not a customer send adapter.
// Deliberately fixed magic inputs and a NANP fictional 555-01xx destination.
// No customer data, live sender, callback, automatic retry or scheduler integration.
import {Buffer} from "node:buffer";
type TestCredentials={accountSid:string;authToken:string};
export type TwilioTestResult={state:"simulated_accepted";messageSid:string}|{state:"simulated_rejected";code:number}|{state:"review";code:string};
const sender="+15005550006";
const destination="+19035550123";
const scenarios={success:destination,invalid:"+15005550001",unroutable:"+15005550002"} as const;
export async function twilioTestDiagnostic(credentials:TestCredentials,scenario:keyof typeof scenarios,send:typeof fetch=fetch):Promise<TwilioTestResult>{
 if(!/^AC[0-9a-fA-F]{32}$/.test(credentials.accountSid)||! /^[0-9a-fA-F]{32}$/.test(credentials.authToken)||!Object.hasOwn(scenarios,scenario))return {state:"review",code:"invalid_configuration"};
 const to=scenarios[scenario];
 try{
  const r=await send("https://api.twilio.com/2010-04-01/Accounts/"+credentials.accountSid+"/Messages.json",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(credentials.accountSid+":"+credentials.authToken).toString("base64"),"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:new URLSearchParams({From:sender,To:to,Body:"The Pothead sandbox diagnostic. No actual order."}).toString(),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  const b=await r.json();
  if(r.ok&&scenario==="success"&&typeof b?.sid==="string"&&/^SM[0-9a-fA-F]{32}$/.test(b.sid)&&b.account_sid===credentials.accountSid&&b.from===sender&&b.to===to&&["queued","accepted"].includes(b.status))return {state:"simulated_accepted",messageSid:b.sid};
  if(r.status===400&&((scenario==="invalid"&&b?.code===21211)||(scenario==="unroutable"&&b?.code===21612)))return {state:"simulated_rejected",code:b.code};
  return {state:"review",code:"unexpected_provider_response"};
 }catch{return {state:"review",code:"uncertain_response"};}
}

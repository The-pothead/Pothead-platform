// Sandbox-only provider adapter. Production sender and recipients intentionally unsupported.
export type SimulatorRecipient="delivered@resend.dev"|"bounced@resend.dev";
export function isSimulatorRecipient(v:unknown):v is SimulatorRecipient{return v==="delivered@resend.dev"||v==="bounced@resend.dev";}
export type SandboxEmail={from:"The Pothead <onboarding@resend.dev>";to:[SimulatorRecipient];subject:string;text:string};
export const TEST_SENDER="The Pothead <onboarding@resend.dev>";
export const TEST_RECIPIENT="delivered@resend.dev";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type ResendOutcome={state:"accepted";providerId:string}|{state:"retry"|"review";code:string};
export function sandboxEmail(subject:string,text:string,recipient:SimulatorRecipient=TEST_RECIPIENT):SandboxEmail{
 if(!isSimulatorRecipient(recipient)||typeof subject!=="string"||!subject.trim()||subject.length>200||[...subject].some(c=>c.charCodeAt(0)<32)||typeof text!=="string"||!text.trim()||text.length>10000)throw Error("PH_INVALID_EMAIL_PAYLOAD");
 return {from:TEST_SENDER,to:[recipient],subject:"[SANDBOX] "+subject,text:"SANDBOX TEST — no real order or payment.\n\n"+text};
}
export async function submitSandboxEmail(key:string,id:string,payload:SandboxEmail,firstSubmitMs:number,now=Date.now(),send:typeof fetch=fetch):Promise<ResendOutcome>{
 if(!/^re_[A-Za-z0-9_-]{10,200}$/.test(key)||!uuid.test(id)||!Number.isFinite(firstSubmitMs)||!Number.isFinite(now)||now<firstSubmitMs||now-firstSubmitMs>=20*3600000)return {state:"review",code:"unsafe_retry"};
 if(!payload||Object.keys(payload).sort().join(",")!=="from,subject,text,to"||payload.from!==TEST_SENDER||!Array.isArray(payload.to)||payload.to.length!==1||!isSimulatorRecipient(payload.to[0])||typeof payload.subject!=="string"||!payload.subject.startsWith("[SANDBOX] ")||payload.subject.length>210||[...payload.subject].some(c=>c.charCodeAt(0)<32)||typeof payload.text!=="string"||!payload.text.startsWith("SANDBOX TEST — no real order or payment.")||payload.text.length>10100)return {state:"review",code:"invalid_payload"};
 try{
  const r=await send("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"pothead-preview/"+id},body:JSON.stringify(payload),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(r.status===429||r.status>=500)return {state:"retry",code:"provider_retry"};
  if(!r.ok)return {state:"review",code:"provider_rejected"};
  const b=await r.json();
  if(typeof b?.id!=="string"||!uuid.test(b.id))return {state:"retry",code:"uncertain_response"};
  return {state:"accepted",providerId:b.id};
 }catch{return {state:"retry",code:"uncertain_response"};}
}

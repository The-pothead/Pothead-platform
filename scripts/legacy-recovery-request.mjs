// Preview-only supervised request; NOT a recurring scheduler.
// A single invocation cannot prove old cron has drained or enforce a cross-host lock.
import {pathToFileURL} from "node:url";
const endpoint="https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox";
const limit=32768;
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const owns=(x,k)=>Object.hasOwn(x,k);
const notificationFields=["reminderCount","rehearsal","testSend","smsRehearsal","waitlistRehearsal","waitlistTestSend"];
export function classifyLegacyResponse(p,action){
 if(!object(p)||p.ok!==true)return "response_review";
 if(action==="probe")return p.stripeAccountVerified===true&&p.databaseVerified===true&&p.signingSecretConfigured===true&&p.resendTestKeyConfigured===true?"probe_ok":"response_review";
 if(action!=="tick")return "response_review";
 const n=p.notifications;
 if(!object(n)||!notificationFields.every(k=>owns(n,k))||owns(n,"state"))return "response_review";
 if(n.reminderCount!==null&&(!Number.isInteger(n.reminderCount)||n.reminderCount<0||n.reminderCount>999999999))return "response_review";
 for(const k of notificationFields.slice(1)){
  const item=n[k];if(item===null)continue;
  const allowed=k==="testSend"||k==="waitlistTestSend"?["idle","accepted"]:["idle","rendered","suppressed"];
  if(!object(item)||!allowed.includes(item.state))return "response_review";
 }
 if(p.idle===true)return ["discovery","payments","refunds","audit"].some(k=>owns(p,k))?"response_review":"tick_ok";
 if(!["discovery","payments","refunds","audit"].every(k=>owns(p,k)))return "response_review";
 if(p.discovery!==null&&p.discovery!=="candidate_queued")return "response_review";
 if(!object(p.payments)||p.payments.failed!==0||p.payments.reviews!==0||![0,1,2].includes(p.payments.completed))return "response_review";
 if(!object(p.refunds)||!["disabled","idle","succeeded"].includes(p.refunds.state))return "response_review";
 if(!object(p.audit)||!["disabled","idle","matched"].includes(p.audit.decision))return "response_review";
 return "tick_ok";
}
async function boundedJson(response){
 const length=response.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))throw Error("response_size");
 if(!response.body)throw Error("missing_response");
 const reader=response.body.getReader();
 const chunks=[];let count=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>limit)throw Error("response_size");chunks.push(value);}
  const data=new Uint8Array(count);let offset=0;
  for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
 }catch(e){try{await reader.cancel();}catch{}throw e;}
 finally{reader.releaseLock();}
}
export async function runLegacyPreviewRequest({action,secret,tickEnabled=false,send=fetch}){
 if(!["probe","tick"].includes(action)||typeof secret!=="string"||!/^[a-f0-9]{64}$/.test(secret)||action==="tick"&&tickEnabled!==true)return {outcome:"configuration_blocked",status:null};
 try{
  const response=await send(endpoint,{method:"POST",headers:{"x-pothead-scheduler-key":secret,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({action}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(60000)});
  if(response.redirected||response.url&&response.url!==endpoint){await response.body?.cancel();return {outcome:"transport_uncertain",status:null};}
  if(response.status!==200){await response.body?.cancel();return {outcome:response.status>=500||response.status>=300&&response.status<400?"transport_uncertain":"http_failure",status:response.status};}
  return {outcome:classifyLegacyResponse(await boundedJson(response),action),status:200};
 }catch{return {outcome:"transport_uncertain",status:null};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const action=process.argv[2]??"probe";
 const result=process.argv.length>3?{outcome:"configuration_blocked",status:null}:await runLegacyPreviewRequest({action,secret:process.env.POTHEAD_LEGACY_SCHEDULER_SECRET,tickEnabled:process.env.POTHEAD_LEGACY_SUPERVISED_TICK_ENABLED==="true"});
 console.log(JSON.stringify(result));
 if(!["probe_ok","tick_ok"].includes(result.outcome))process.exitCode=1;
}

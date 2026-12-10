// Preview-only Resend simulator. Never sends to a real owner or customer.
import {pathToFileURL} from "node:url";
import {sandboxEmail,submitSandboxEmail} from "../lib/resend-sandbox.ts";
import {isRecoveryAlertKey} from "./customer-recovery-alert-policy.mjs";
import {runRecoveryMonitorCycle} from "./customer-recovery-monitor-runner.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const titles={incident:"Payment recovery attention",reminder:"Payment recovery reminder",recovered:"Payment recovery restored"};
export function monitorSimulatorTransport(env,send=fetch,clock=Date.now){
 if(env?.POTHEAD_MONITOR_SIMULATOR_ENABLED!=="true"||typeof env.POTHEAD_MONITOR_RESEND_TEST_KEY!=="string"||!/^re_[A-Za-z0-9_-]{10,200}$/.test(env.POTHEAD_MONITOR_RESEND_TEST_KEY))return null;
 return async(event,signal)=>{
  if(!event||!uuid.test(event.id)||!Object.hasOwn(titles,event.type)||!isRecoveryAlertKey(event.key)||(event.type==="recovered")!==(event.key==="normal:")||!Number.isSafeInteger(event.createdAt)||event.createdAt<0||!(signal instanceof AbortSignal)||signal.aborted)return {accepted:false};
  const email=sandboxEmail(titles[event.type],"Preview monitoring rehearsal only.\nCondition: "+event.key+"\nEvent: "+event.id+"\nRecorded: "+new Date(event.createdAt).toISOString());
  const outcome=await submitSandboxEmail(env.POTHEAD_MONITOR_RESEND_TEST_KEY,event.id,email,event.createdAt,clock(),(url,init)=>send(url,{...init,signal:AbortSignal.any([signal,init.signal])}));
  return outcome.state==="accepted"?{accepted:true,id:event.id}:{accepted:false};
 };
}
export async function runMonitorSimulator(env,send=fetch,clock=Date.now){
 const deliver=monitorSimulatorTransport(env,send,clock);
 if(!deliver)return {status:"failed",reason:"simulator_disabled_or_unconfigured",exitCode:2};
 return runRecoveryMonitorCycle({env,directory:env.POTHEAD_MONITOR_STATE_DIRECTORY,deliver,send,clock});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=process.argv.length===2?await runMonitorSimulator(process.env):{status:"failed",reason:"unexpected_arguments",exitCode:2};
 console.log(JSON.stringify(result));process.exitCode=result.exitCode;
}

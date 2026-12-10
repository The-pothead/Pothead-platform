// Single cycle orchestration. No provider selected or scheduled execution installed.
import {isAbsolute} from "node:path";
import {lstat} from "node:fs/promises";
import {collectRecoveryHealth} from "./customer-recovery-collector.mjs";
import {runRecoveryAlertOutbox} from "./customer-recovery-alert-outbox.mjs";
import {recoveryAlertDecision} from "./customer-recovery-alert-policy.mjs";
const failure=(reason,health=null)=>({status:"failed",reason,health,exitCode:2});
export async function runRecoveryMonitorCycle({env,directory,deliver,send=fetch,clock=Date.now,deliveryDeadlineMs=8000}){
 if(process.platform==="win32"||!env||typeof directory!=="string"||!isAbsolute(directory)||typeof deliver!=="function"||!Number.isSafeInteger(deliveryDeadlineMs)||deliveryDeadlineMs<1||deliveryDeadlineMs>8000)return failure("monitor_configuration_invalid");
 try{
  const d=await lstat(directory);
  if(!d.isDirectory()||d.isSymbolicLink()||(d.mode&0o077)!==0||d.uid!==process.getuid())return failure("monitor_directory_invalid");
 }catch{return failure("monitor_directory_invalid");}
 const health=await collectRecoveryHealth(env,send,clock);
 // Ensure all externally visible results are the evaluator's fixed codes, never arbitrary response text.
 try{recoveryAlertDecision(health,null,clock());}catch{return failure("monitor_clock_invalid");}
 try{
  const outcome=await runRecoveryAlertOutbox({directory,result:health,clock,deliver:async event=>{
   const signal=AbortSignal.timeout(deliveryDeadlineMs);
   return await new Promise((resolve,reject)=>{
    const abort=()=>reject(Error("PH_DELIVERY_TIMEOUT"));
    signal.addEventListener("abort",abort,{once:true});
    Promise.resolve().then(()=>deliver(event,signal)).then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
   });
  }});
  if(outcome.status==="busy")return failure("monitor_runner_busy",health);
  if(outcome.status==="pending")return failure("monitor_delivery_pending",health);
  if(outcome.status!=="idle"&&outcome.status!=="delivered")return failure("monitor_outbox_unavailable",health);
  return {status:"completed",health,delivery:outcome.status,...(outcome.type?{eventType:outcome.type}:{}),exitCode:0};
 }catch{return failure("monitor_outbox_unavailable",health);}
}

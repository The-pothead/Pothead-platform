// PH-053E: read-only evaluator for an independently collected preview health snapshot.
// No network, provider credentials, payment actions, scheduler installation, or alert delivery.
import {pathToFileURL} from "node:url";
const counts=["queued","due","running","expiredLeases","review","retrying","oldestDueSeconds"];
const states=["unknown","disabled","stale","failed","recent"];
const invalid=reason=>({ok:false,level:"unknown",reasons:[reason]});
export function evaluateRecoveryHealth(h,now=Date.now()){
 if(!h||typeof h!=="object"||Array.isArray(h)||h.previewOnly!==true||!Number.isFinite(now)||typeof h.checkedAt!=="string"||!counts.every(k=>Number.isSafeInteger(h[k])&&h[k]>=0)||!states.includes(h.scheduler)||typeof h.recoveryEnabled!=="boolean"||h.due>h.queued||h.expiredLeases>h.running||h.retrying>h.queued+h.running||(h.due===0&&h.oldestDueSeconds!==0))return invalid("invalid_snapshot");
 const checked=Date.parse(h.checkedAt);
 if(!Number.isFinite(checked)||checked>now+30000)return invalid("invalid_snapshot_time");
 if(now-checked>120000)return invalid("stale_snapshot");
 const last=h.lastSchedulerSuccess===null?null:typeof h.lastSchedulerSuccess==="string"?Date.parse(h.lastSchedulerSuccess):NaN;
 if(last!==null&&(!Number.isFinite(last)||last>checked+30000))return invalid("invalid_scheduler_time");
 if(h.scheduler==="recent"&&(last===null||now-last>180000))return invalid("scheduler_evidence_stale");
 const reasons=[];
 if(!h.recoveryEnabled)reasons.push("recovery_disabled");
 if(h.scheduler!=="recent")reasons.push("scheduler_"+h.scheduler);
 if(h.oldestDueSeconds>=180)reasons.push("overdue_queue");
 if(h.expiredLeases>0)reasons.push("expired_leases");
 if(h.review>0)reasons.push("manual_review");
 if(h.retrying>0)reasons.push("repeated_attempts");
 return {ok:reasons.length===0,level:reasons.length?"attention":"normal",reasons};
}
async function main(){
 try{
  if(process.argv.length!==2)throw Error("unexpected_arguments");
  let input="",bytes=0;
  process.stdin.setEncoding("utf8");
  for await(const chunk of process.stdin){bytes+=Buffer.byteLength(chunk);if(bytes>8192)throw Error("oversized_input");input+=chunk;}
  const result=evaluateRecoveryHealth(JSON.parse(input));
  console.log(JSON.stringify(result));process.exitCode=result.ok?0:result.level==="unknown"?2:1;
 }catch{console.log(JSON.stringify(invalid("snapshot_unavailable")));process.exitCode=2;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();

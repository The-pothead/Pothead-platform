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
// End-to-end mode additionally requires fresh evidence of an actual successful worker tick.
export function evaluateWorkerHeartbeat(h,now=Date.now()){
 if(!h||typeof h!=="object"||Array.isArray(h)||h.previewOnly!==true||!Number.isFinite(now)||typeof h.checkedAt!=="string"||typeof h.unfinished!=="boolean"||![null,"ok","failed"].includes(h.lastOutcome))return invalid("heartbeat_unavailable");
 const checked=Date.parse(h.checkedAt);
 if(!Number.isFinite(checked)||checked>now+30000)return invalid("heartbeat_unavailable");
 if(now-checked>120000)return invalid("heartbeat_stale");
 const parse=v=>v===null?null:typeof v==="string"?Date.parse(v):NaN;
 const started=parse(h.lastStartedAt),completed=parse(h.lastCompletedAt),success=parse(h.lastSuccessAt);
 if([started,completed,success].some(v=>v!==null&&(!Number.isFinite(v)||v>checked+30000))||(completed===null)!==(h.lastOutcome===null)||(started===null&&(completed!==null||h.unfinished))||(completed===null&&success!==null)||(started!==null&&completed===null&&!h.unfinished)||(started!==null&&completed!==null&&!h.unfinished&&completed<started)||(success!==null&&completed!==null&&success>completed)||(h.lastOutcome==="ok"&&success!==completed))return invalid("heartbeat_unavailable");
 const reasons=[];
 if(h.lastOutcome==="failed")reasons.push("heartbeat_failed");
 if(h.unfinished&&started!==null&&now-started>90000)reasons.push("heartbeat_unfinished");
 if(success!==null&&now-success>180000)reasons.push("heartbeat_stale");
 if(completed!==null&&now-completed>180000&&!reasons.includes("heartbeat_stale"))reasons.push("heartbeat_stale");
 if(reasons.length)return {ok:false,level:"attention",reasons};
 if(success===null||completed===null)return invalid("heartbeat_unavailable");
 return {ok:true,level:"normal",reasons:[]};
}
export function evaluateEndToEndRecovery(queue,heartbeat,now=Date.now()){
 const q=evaluateRecoveryHealth(queue,now),h=evaluateWorkerHeartbeat(heartbeat,now);
 const reasons=[...new Set([...q.reasons,...h.reasons])];
 return {ok:q.ok&&h.ok,level:q.level==="attention"||h.level==="attention"?"attention":q.ok&&h.ok?"normal":"unknown",reasons};
}
async function main(){
 try{
  const endToEnd=process.argv.length===3&&process.argv[2]==="--end-to-end";
  if(process.argv.length!==2&&!endToEnd)throw Error("unexpected_arguments");
  let input="",bytes=0;
  process.stdin.setEncoding("utf8");
  for await(const chunk of process.stdin){bytes+=Buffer.byteLength(chunk);if(bytes>8192)throw Error("oversized_input");input+=chunk;}
  const parsed=JSON.parse(input);
  const result=endToEnd?evaluateEndToEndRecovery(parsed?.queue,parsed?.heartbeat):evaluateRecoveryHealth(parsed);
  console.log(JSON.stringify(result));process.exitCode=result.ok?0:result.level==="unknown"?2:1;
 }catch{console.log(JSON.stringify(invalid("snapshot_unavailable")));process.exitCode=2;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();

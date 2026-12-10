// Pure policy; caller must persist state only after successful delivery.
const codes=new Set(["invalid_snapshot","invalid_snapshot_time","stale_snapshot","invalid_scheduler_time","scheduler_evidence_stale","snapshot_unavailable","recovery_disabled","scheduler_unknown","scheduler_disabled","scheduler_stale","scheduler_failed","overdue_queue","expired_leases","manual_review","repeated_attempts","heartbeat_unavailable","heartbeat_stale","heartbeat_failed","heartbeat_unfinished"]);
export function isRecoveryAlertKey(key){
 if(key==="normal:")return true;
 if(typeof key!=="string"||key.length>512)return false;
 const [level,reason,...extra]=key.split(":");
 if(extra.length||!["attention","unknown"].includes(level)||!reason)return false;
 const parts=reason.split(",");
 return parts.every(x=>codes.has(x))&&[...new Set(parts)].sort().join(",")===reason;
}
export function recoveryAlertDecision(result,previous=null,now=Date.now()){
 if(!Number.isSafeInteger(now)||now<0)throw Error("invalid clock");
 const valid=result&&typeof result==="object"&&["normal","attention","unknown"].includes(result.level)&&Array.isArray(result.reasons)&&result.reasons.every(x=>codes.has(x))&&result.ok===(result.level==="normal")&&(result.level==="normal")===(result.reasons.length===0);
 const key=valid?result.level+":"+[...new Set(result.reasons)].sort().join(","):"unknown:invalid_snapshot";
 const normal=key==="normal:";
 if(previous!==null&&(!previous||!isRecoveryAlertKey(previous.key)||!Number.isSafeInteger(previous.deliveredAt)||previous.deliveredAt<0||previous.deliveredAt>now))throw Error("invalid alert state");
 if(normal&&!previous)return {event:null,next:null};
 if(normal&&previous.key==="normal:")return {event:null,next:previous};
 if(!normal&&previous?.key===key&&now-previous.deliveredAt<900000)return {event:null,next:previous};
 const type=normal?"recovered":previous?.key===key?"reminder":"incident";
 return {event:{type,key},next:{key,deliveredAt:now}};
}

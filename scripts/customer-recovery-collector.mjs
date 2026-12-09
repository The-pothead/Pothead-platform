// Independent preview-only client. No owner session, worker key, database login or service-role key.
import {pathToFileURL} from "node:url";
import {evaluateEndToEndRecovery} from "./customer-recovery-watchdog.mjs";
const url="https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_monitor_snapshot";
const unavailable=()=>({ok:false,level:"unknown",reasons:["snapshot_unavailable"]});
export async function collectRecoveryHealth(env,send=fetch,clock=Date.now){
 try{
  const key=env.POTHEAD_MONITOR_PUBLISHABLE_KEY,token=env.POTHEAD_MONITOR_TOKEN;
  if(typeof key!=="string"||!/^sb_publishable_[A-Za-z0-9_-]{16,200}$/.test(key)||typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token))return unavailable();
  const r=await send(url,{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_token:token}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
  if(!r.ok||!r.body)return unavailable();
  const reader=r.body.getReader();let size=0;const decoder=new TextDecoder("utf-8",{fatal:true});let raw="";
  try{
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){void reader.cancel().catch(()=>{});return unavailable();}raw+=decoder.decode(value,{stream:true});}
   raw+=decoder.decode();
  }finally{reader.releaseLock();}
  const snapshot=JSON.parse(raw);
  if(!snapshot||Object.keys(snapshot).length!==2||!snapshot.queue||!snapshot.heartbeat||snapshot.queue.checkedAt!==snapshot.heartbeat.checkedAt)return unavailable();
  return evaluateEndToEndRecovery(snapshot.queue,snapshot.heartbeat,clock());
 }catch{return unavailable();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=process.argv.length===2?await collectRecoveryHealth(process.env):unavailable();
 console.log(JSON.stringify(result));process.exitCode=result.ok?0:result.level==="unknown"?2:1;
}

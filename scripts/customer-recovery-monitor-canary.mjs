// Unprovisioned negative HTTP test. Run only against preview. Marker is deliberately NOT a credential.
import {randomBytes} from "node:crypto";
import {pathToFileURL} from "node:url";
const url="https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_monitor_snapshot";
export async function monitorCanary(env,send=fetch){
 const key=env.POTHEAD_MONITOR_PUBLISHABLE_KEY;
 if(typeof key!=="string"||!/^sb_publishable_[A-Za-z0-9_-]{16,200}$/.test(key))return {status:"unavailable"};
 const marker=randomBytes(32).toString("hex");
 const sentAt=new Date().toISOString();
 try{
  const r=await send(url,{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_token:marker}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
  // Do not echo response text, which might contain unsafe data.
  let denied=false;
  if(r.status===400&&r.body){
   const reader=r.body.getReader();let raw="",size=0;const decoder=new TextDecoder("utf8",{fatal:true});
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){void reader.cancel().catch(()=>{});throw Error("oversized");}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
   const e=JSON.parse(raw);denied=e.code==="P0001"&&e.message==="PH_MONITOR_DENIED";
  }else if(r.body)void r.body.cancel().catch(()=>{});
  return {status:denied?"denied":r.ok?"unexpected_success":"unverified",httpStatus:r.status,sentAt,marker};
 }catch{return {status:"unverified",sentAt,marker};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const r=process.argv.length===2?await monitorCanary(process.env):{status:"unavailable"};
 console.log(JSON.stringify(r));process.exitCode=r.status==="denied"?0:2;
}

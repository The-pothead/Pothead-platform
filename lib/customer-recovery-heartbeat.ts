// Optional preview-only telemetry; never changes a payment outcome.
const endpoint="https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/";
export function customerHeartbeat(key:string,send:typeof fetch=fetch){
 async function rpc(name:string,body:unknown){
  if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_HEARTBEAT_UNAVAILABLE");
  const r=await send(endpoint+name,{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2000)});
  if(!r.ok)throw Error("PH_HEARTBEAT_UNAVAILABLE");return r.json();
 }
 return {start:async():Promise<string|null>=>{try{const t=await rpc("pothead_menu_v2_customer_heartbeat_start",{});return typeof t==="string"&&/^[1-9][0-9]{0,17}$/.test(t)?t:null;}catch{return null;}},
 finish:async(ticket:string|null,ok:boolean):Promise<boolean>=>{if(!ticket)return false;try{return await rpc("pothead_menu_v2_customer_heartbeat_finish",{p_ticket:ticket,p_ok:ok})===true;}catch{return false;}}};
}

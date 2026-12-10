import {customerCheckoutConfig} from "./customer-checkout-transport";
import {readExperimentArchive,type ExperimentArchive} from "./experiment-archive";
export async function publishedExperimentArchive(host:string|null,send:typeof fetch=fetch):Promise<ExperimentArchive>{
 const c=customerCheckoutConfig();
 if(!c||host!==new URL(c.origin).host)return {state:"unavailable",experiments:[]};
 try{const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_experiment_archive",{method:"POST",headers:{apikey:c.key,"Content-Type":"application/json",Accept:"application/json"},body:"{}",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)});if(!r.ok)return {state:"unavailable",experiments:[]};return {state:"ready",experiments:readExperimentArchive(await r.json())};}catch{return {state:"unavailable",experiments:[]};}
}

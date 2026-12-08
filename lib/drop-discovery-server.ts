import {customerCheckoutConfig} from "./customer-checkout-transport";
import {readDiscovery,type Discovery} from "./drop-discovery";
export async function publishedDrops(host:string|null,send:typeof fetch=fetch):Promise<Discovery>{
 const c=customerCheckoutConfig();
 if(!c?.enabled||host!==new URL(c.origin).host)return {state:"disabled",drops:[]};
 try{const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_customer_discover",{method:"POST",headers:{apikey:c.key,"Content-Type":"application/json",Accept:"application/json"},body:"{}",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)});if(!r.ok)return {state:"unavailable",drops:[]};return {state:"ready",drops:readDiscovery(await r.json())};}catch{return {state:"unavailable",drops:[]};}
}

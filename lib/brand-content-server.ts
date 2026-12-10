// Server-only: fixed preview endpoint and key, no owner records or secrets sent to the client.
import {customerCheckoutConfig} from "./customer-checkout-transport";
import {readPublicBrand,type PublicBrandRecord} from "./brand-content";
export async function publishedBrand(host:string|null,send:typeof fetch=fetch):Promise<PublicBrandRecord[]>{
 const c=customerCheckoutConfig();
 if(!c||host!==new URL(c.origin).host)return [];
 try{const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_brand_content_public",{method:"POST",headers:{apikey:c.key,"Content-Type":"application/json",Accept:"application/json"},body:"{}",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)});if(!r.ok)return [];return readPublicBrand(await r.json());}catch{return [];}
}

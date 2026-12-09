// Optional preview-only network budget. Never store raw network addresses.
import {createHmac} from "node:crypto";
import {isIP} from "node:net";
type RateAction="issue"|"reserve";
export function checkoutNetworkDigest(headers:Headers,key:string):string{
 if(!/^[a-f0-9]{64}$/.test(key))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 const raw=headers.get("x-vercel-forwarded-for")?.trim()??"";
 const family=isIP(raw);
 if(!family||raw.includes("%"))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 let network=raw;
 if(family===6){
  const canonical=new URL("http://["+raw+"]/").hostname.slice(1,-1);
  const halves=canonical.split("::"),left=halves[0]?halves[0].split(":"):[],right=halves.length===2&&halves[1]?halves[1].split(":"):[];
  const groups=halves.length===2?[...left,...Array(8-left.length-right.length).fill("0"),...right]:left;
  if(groups.length!==8)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
  const normalized=groups.map(g=>g.padStart(4,"0"));
  if(normalized.slice(0,6).join(":")==="0000:0000:0000:0000:0000:ffff"){
   const a=parseInt(normalized[6],16),b=parseInt(normalized[7],16);
   network=[a>>8,a&255,b>>8,b&255].join(".");
  }else network=normalized.slice(0,4).join(":")+"/64";
 }
 return createHmac("sha256",Buffer.from(key,"hex")).update("pothead:preview:checkout-network:v1:"+network).digest("hex");
}
export function customerCheckoutRateGuard(env:Record<string,string|undefined>,headers:Headers,dbKey:string,send:typeof fetch=fetch){
 if(env.POTHEAD_MENU_V2_CHECKOUT_RATE_ENABLED!=="true")return undefined;
 return async(action:RateAction)=>{
  if(env.VERCEL_ENV!=="preview"||env.POTHEAD_AUTH_PROJECT_REF!=="yozgttytfcfornpsxcie"||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(dbKey))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
  const digest=checkoutNetworkDigest(headers,env.POTHEAD_MENU_V2_CHECKOUT_RATE_KEY??"");
  let allowed:unknown;
  try{
   const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_checkout_rate_take",{method:"POST",headers:{apikey:dbKey,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_digest:digest,p_action:action}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(3000)});
   if(!r.ok)throw Error("unavailable");allowed=await r.json();
  }catch{throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");}
  if(allowed===false)throw Error("PH_CHECKOUT_RATE_LIMIT");
  if(allowed!==true)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 };
}

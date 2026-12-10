// Server-only sandbox transport; no Stripe configuration or payment path.
import {authConfig,PERMANENT_ORIGIN} from "./owner-auth.ts";
const url="https://yozgttytfcfornpsxcie.supabase.co";
const secretPattern=/^sb_secret_[A-Za-z0-9_-]{16,200}$/;
export function rehearsalConfig(env:Record<string,string|undefined>=process.env,recoveryOnly=false){
 const key=env.POTHEAD_COMMERCE_DB_SECRET,cfg=authConfig(env);
 if(env.VERCEL_ENV!=="preview"||(!recoveryOnly&&env.POTHEAD_MENU_V2_REHEARSAL_ENABLED!=="true")||env.POTHEAD_AUTH_PROJECT_REF!=="yozgttytfcfornpsxcie"||!cfg||cfg.url!==url||cfg.origin===PERMANENT_ORIGIN||!new URL(cfg.origin).hostname.endsWith(".vercel.app")||!key||!secretPattern.test(key))return null;
 return {cfg,key};
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
type Input={action:"slots"|"list";drop:string}|{action:"status"|"release";drop:string;id:string}|{action:"reserve";drop:string;id:string;slot:string;request:unknown};
export function parseRehearsalInput(raw:unknown):Input{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("PH_INVALID_V2_REHEARSAL");
 const b=raw as Record<string,unknown>;
 if(typeof b.drop!=="string"||!uuid.test(b.drop))throw Error("PH_INVALID_V2_REHEARSAL");
 const exact=(keys:string[])=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
 if((b.action==="slots"||b.action==="list")&&exact(["action","drop"]))return {action:b.action,drop:b.drop};
 if(typeof b.id!=="string"||!uuid.test(b.id))throw Error("PH_INVALID_V2_REHEARSAL");
 if((b.action==="status"||b.action==="release")&&exact(["action","drop","id"]))return {action:b.action,drop:b.drop,id:b.id};
 if(b.action==="reserve"&&exact(["action","drop","id","slot","request"])&&typeof b.slot==="string"&&uuid.test(b.slot))return {action:"reserve",drop:b.drop,id:b.id,slot:b.slot,request:b.request};
 throw Error("PH_INVALID_V2_REHEARSAL");
}
export async function rehearsalWorker(key:string,action:Input["action"],drop:string,id:string|null,envelope:unknown,send:typeof fetch=fetch){
 if(!secretPattern.test(key)||!uuid.test(drop)||(id!==null&&!uuid.test(id))||!["slots","list","reserve","status","release"].includes(action))throw Error("PH_INVALID_V2_REHEARSAL");
 const r=await send(url+"/rest/v1/rpc/pothead_menu_v2_rehearsal_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_drop:drop,p_id:id,p_envelope:envelope}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const codes=["PH_PREVIEW_DISABLED","PH_V2_REHEARSAL_DISABLED","PH_INVALID_V2_REHEARSAL","PH_DRAFT_ONLY","PH_MENU_V2_CONFLICT","PH_STOCK_PLAN_REQUIRED","PH_STOCK_SHORTAGE","PH_STOCK_HOLDS_ACTIVE","PH_IDEMPOTENCY_CONFLICT","PH_INVALID_STOCK_DEMAND","PH_INVALID_DROP","PH_PAYMENT_REVIEW"];throw Error(codes.includes(b?.message)?b.message:"PH_V2_REHEARSAL_UNCERTAIN");}
 return b;
}

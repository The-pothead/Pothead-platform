// Preview-only pickup details. No marketing, notification or provider PII transfer.
import {checkoutProof} from "./customer-checkout-session.ts";
export type PickupDetails={name:string;phone:string;color:string;make:string;model:string};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function bad():never{throw Error("PH_INVALID_PICKUP_DETAILS");}
function obj(v:unknown):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))return bad();return v as Record<string,unknown>;}
function exact(b:Record<string,unknown>,keys:string[]){if(Object.keys(b).length!==keys.length||!keys.every(k=>Object.hasOwn(b,k)))bad();}
function field(v:unknown,max:number){if(typeof v!=="string"||/[\u0000-\u001f\u007f-\u009f]/.test(v))return bad();const s=v.trim();if(!s||Array.from(s).length>max)return bad();return s;}
export function normalizePickupDetails(raw:unknown):PickupDetails{
 const b=obj(raw);exact(b,["name","phone","color","make","model"]);
 if(typeof b.phone!=="string"||b.phone.length>32||!/^[+0-9 ().-]+$/.test(b.phone))return bad();
 const digits=b.phone.replace(/[^0-9]/g,"");
 const phone=digits.length===10?"+1"+digits:digits.length===11&&digits.startsWith("1")?"+"+digits:"";
 if(!/^\+1[2-9][0-9]{9}$/.test(phone))return bad();
 return {name:field(b.name,80),phone,color:field(b.color,30),make:field(b.make,40),model:field(b.model,50)};
}
export function parsePickupAction(raw:unknown){
 const b=obj(raw);
 if(typeof b.id!=="string"||!uuid.test(b.id))return bad();
 if(b.action==="read"){exact(b,["action","id"]);return {action:"read" as const,id:b.id,details:null};}
 if(b.action==="save"){exact(b,["action","id","details"]);return {action:"save" as const,id:b.id,details:normalizePickupDetails(b.details)};}
 return bad();
}
export async function runPickupAction(key:string,cookie:unknown,input:ReturnType<typeof parsePickupAction>,send:typeof fetch=fetch){
 const proof=checkoutProof(cookie);
 if(!proof)throw Error("PH_CHECKOUT_SESSION_REQUIRED");
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 const r=await send("https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_menu_v2_customer_pickup_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:input.action,p_session:proof.id,p_digest:proof.digest,p_id:input.id,p_payload:input.details}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok){const known=["PH_CHECKOUT_SESSION_REQUIRED","PH_INVALID_PICKUP_DETAILS","PH_PICKUP_DETAILS_LOCKED","PH_V2_CUSTOMER_DISABLED","PH_PREVIEW_DISABLED"];throw Error(known.includes(b?.message)?b.message:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE");}
 return b===null?null:normalizePickupDetails(b);
}

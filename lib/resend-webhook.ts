import {createHmac,timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";
const url="https://yozgttytfcfornpsxcie.supabase.co";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds=new Set(["email.sent","email.delivered","email.delivery_delayed","email.bounced","email.failed","email.suppressed","email.complained"]);
const reply=(status:number)=>new Response(null,{status,headers:{"Cache-Control":"no-store"}});
export function verifyResendEvent(raw:Uint8Array,headers:Headers,secret:string,now:number){
 const id=headers.get("svix-id")??"",stamp=headers.get("svix-timestamp")??"",sig=headers.get("svix-signature")??"";
 if(!/^msg_[A-Za-z0-9_-]{1,180}$/.test(id)||!/^\d{1,12}$/.test(stamp)||Math.abs(now-Number(stamp))>300||!Number.isFinite(now)||!/^whsec_[A-Za-z0-9+/=_-]{16,256}$/.test(secret)||sig.length>2048)throw Error("invalid signature");
 const key=Buffer.from(secret.slice(6),"base64");if(key.length<16)throw Error("invalid signature");
 const expected=createHmac("sha256",key).update(id+"."+stamp+".").update(raw).digest();
 const match=sig.split(" ").some(s=>{if(!/^v1,[A-Za-z0-9+/]{43}=$/.test(s))return false;const got=Buffer.from(s.slice(3),"base64");return got.length===expected.length&&timingSafeEqual(got,expected);});
 if(!match)throw Error("invalid signature");
 const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
 if(!kinds.has(b?.type))return null;
 const d=b.data;
 if(!d||!Array.isArray(d.to)||d.to.length!==1||!["delivered@resend.dev","bounced@resend.dev"].includes(d.to[0])||typeof d.from!=="string"||!["The Pothead <onboarding@resend.dev>","onboarding@resend.dev"].includes(d.from)||typeof d.subject!=="string"||!d.subject.startsWith("[SANDBOX] "))return null;
 if(typeof d.email_id!=="string"||!uuid.test(d.email_id)||typeof b.created_at!=="string"||!Number.isFinite(Date.parse(b.created_at))||Date.parse(b.created_at)>now*1000+300000)throw Error("invalid event");
 return {p_event:id,p_provider:d.email_id,p_kind:b.type,p_occurred:new Date(b.created_at).toISOString()};
}
export async function resendWebhook(req:Request,env:Record<string,string|undefined>,send:typeof fetch=fetch,now=()=>Math.floor(Date.now()/1000)){
 if(req.method!=="POST")return reply(405);
 if(env.SUPABASE_URL!==url)return reply(503);
 let key:unknown;try{key=JSON.parse(env.SUPABASE_SECRET_KEYS??"{}").default;}catch{return reply(503);}
 const secret=env.POTHEAD_RESEND_TEST_WEBHOOK_SECRET;
 if(typeof key!=="string"||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!secret||!/^whsec_[A-Za-z0-9+/=_-]{16,256}$/.test(secret))return reply(503);
 if(!req.body)return reply(400);
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>65536){await reader.cancel();return reply(413);}chunks.push(r.value);}}catch{return reply(400);}finally{reader.releaseLock();}
 const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.length;}
 let event;try{event=verifyResendEvent(raw,req.headers,secret,now());}catch{return reply(400);}
 if(!event)return reply(200);
 try{
  const r=await send(url+"/rest/v1/rpc/pothead_record_notification_provider_event",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(event),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)return reply(503);
  const result=await r.json();return reply(result==="recorded"||result==="duplicate"?200:503);
 }catch{return reply(503);}
}

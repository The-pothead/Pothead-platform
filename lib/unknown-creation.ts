// Read-only bounded discovery: a list match is a candidate, never payment proof.
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import type {StripeTestConfig} from "./stripe-test.ts";
export type UnknownCandidate={jobId:string;holdId:string;windowStart:number;windowEnd:number};
export type Discovery={windowStart:number;windowEnd:number;pages:number;scanned:number;matches:number;complete:boolean;sessionId:string|null};
const session=/^cs_test_[A-Za-z0-9]{1,192}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function discoverUnknownSession(c:StripeTestConfig,q:UnknownCandidate,send:typeof fetch=fetch):Promise<Discovery>{
 if(!/^sk_test_[A-Za-z0-9]+$/.test(c.secret)||!uuid.test(q.holdId)||!Number.isSafeInteger(q.windowStart)||!Number.isSafeInteger(q.windowEnd)||q.windowStart<0||q.windowEnd-q.windowStart!==2220)throw Error("PH_INVALID_DISCOVERY_WINDOW");
 const seen=new Set<string>(),matches=new Set<string>();let pages=0,complete=false,cursor:string|undefined;
 for(let i=0;i<3;i++){
  const params=new URLSearchParams({"created[gte]":String(q.windowStart),"created[lte]":String(q.windowEnd),limit:"100"});if(cursor)params.set("starting_after",cursor);
  const r=await send("https://api.stripe.com/v1/checkout/sessions?"+params,{method:"GET",headers:{Authorization:"Bearer "+c.secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000)});
  if(!r.ok)throw Error("PH_DISCOVERY_UNAVAILABLE");
  const b=await r.json();
  if(b?.object!=="list"||!Array.isArray(b.data)||b.data.length>100||typeof b.has_more!=="boolean"||(b.has_more&&b.data.length===0))throw Error("PH_DISCOVERY_INVALID_LIST");
  pages++;
  for(const s of b.data){
   if(s?.object!=="checkout.session"||s.livemode!==false||typeof s.id!=="string"||!session.test(s.id)||!Number.isSafeInteger(s.created)||s.created<q.windowStart||s.created>q.windowEnd||seen.has(s.id))throw Error("PH_DISCOVERY_INVALID_LIST");
   seen.add(s.id);
   // Even inconsistent metadata must be investigated, not silently treated as absent.
   if(s.client_reference_id===q.holdId||s.metadata?.reservation_id===q.holdId)matches.add(s.id);
  }
  if(!b.has_more){complete=true;break;}
  cursor=b.data[b.data.length-1].id;
 }
 return {windowStart:q.windowStart,windowEnd:q.windowEnd,pages,scanned:seen.size,matches:matches.size,complete,sessionId:complete&&matches.size===1?[...matches][0]:null};
}
export function unknownCreationStore(key:string,send:typeof fetch=fetch){
 const url="https://yozgttytfcfornpsxcie.supabase.co";
 if(!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key))throw Error("PH_COMMERCE_DISABLED");
 async function call(action:"next"|"record",job:string|null,scan:Discovery|null){
  const r=await send(url+"/rest/v1/rpc/pothead_unknown_creation_worker",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_job:job,p_scan:scan}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("PH_DISCOVERY_DB_UNAVAILABLE");return r.json();
 }
 return {next:()=>call("next",null,null) as Promise<UnknownCandidate|null>,record:(job:string,scan:Discovery)=>call("record",job,scan)};
}

"use client";
import {ReportBars} from "./report-charts";
import {useRef,useState} from "react";
type Issue={kind:"payment"|"refund";target_id:string;reservation_id:string;drop_id:string|null;state:string;attempts:number;result_code:string|null;recorded_at:string;retryable:boolean};
type Health={previewOnly:true;checkedAt:string;queued:number;due:number;running:number;expiredLeases:number;review:number;retrying:number;oldestDueSeconds:number;scheduler:"unknown"|"disabled"|"stale"|"failed"|"recent";lastSchedulerSuccess:string|null;recoveryEnabled:boolean};
type Report={previewOnly:true;offset:number;total:number;reviewCount:number;recoveryEnabled:boolean;items:Issue[]};
const labels:Record<string,string>={queued:"Queued",running:"Checking provider",review:"Needs review",approved:"Refund approved",creating:"Provider submission uncertain",attached:"Refund pending"};
const codes:Record<string,string>={retry_exhausted:"Automatic checks exhausted",retryable_failure:"Temporary provider or database failure",uncertain_session_creation:"Original payment session unknown",unknown_reservation:"Unknown reservation",unexpected_provider_session:"Unexpected payment session",manual_review:"Payment evidence requires review",evidence_mismatch:"Provider evidence mismatch",retry_or_idempotency_limit:"Retry or submission time limit reached",owner_retry_read:"Owner requested another verification",failed:"Provider reported failure",canceled:"Provider reported cancellation",pending:"Provider refund pending",requires_action:"Provider requires action"};
const number=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
async function post(body:unknown){
 const r=await fetch("/api/owner/menu-v2/exceptions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(15000)});
 const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"PH_REQUEST_FAILED");return b.result;
}
export default function CustomerExceptions(){
 const [report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [health,setHealth]=useState<Health|null>(null),[healthError,setHealthError]=useState("");
 async function refreshHealth(){
  setHealth(null);setHealthError("");
  try{
   const h=await post({action:"health"}) as Health;
   if(!h||h.previewOnly!==true||!Number.isFinite(Date.parse(h.checkedAt))||![h.queued,h.due,h.running,h.expiredLeases,h.review,h.retrying,h.oldestDueSeconds].every(number)||h.due>h.queued||h.expiredLeases>h.running||h.retrying>h.queued+h.running||!["unknown","disabled","stale","failed","recent"].includes(h.scheduler)||typeof h.recoveryEnabled!=="boolean"||(h.lastSchedulerSuccess!==null&&!Number.isFinite(Date.parse(h.lastSchedulerSuccess))))throw Error("PH_REQUEST_FAILED");
   setHealth(h);
  }catch{setHealthError("Health snapshot unavailable. Scheduler and queue health are unverified.");}
 }
 const pending=useRef<{kind:Issue["kind"];target:string;request:string}|null>(null),lock=useRef(false);
 async function load(offset:number){
  const r=await post({action:"list",offset}) as Report;
  if(!r||r.previewOnly!==true||r.offset!==offset||!number(r.total)||!number(r.reviewCount)||r.reviewCount>r.total||typeof r.recoveryEnabled!=="boolean"||!Array.isArray(r.items)||r.items.length>20||r.items.some(i=>!["payment","refund"].includes(i.kind)||typeof i.target_id!=="string"||typeof i.reservation_id!=="string"||!Object.hasOwn(labels,i.state)||!number(i.attempts)||i.attempts>8||typeof i.retryable!=="boolean"||!Number.isFinite(Date.parse(i.recorded_at))))throw Error("PH_REQUEST_FAILED");
  setReport(r);
 }
 async function work(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");setNotice("");
  try{await fn();}catch(e){const code=e instanceof Error?e.message:"";setError(code==="PH_RECOVERY_MANUAL_REVIEW"?"This case requires manual investigation. No provider write or release was performed.":code==="PH_V2_CUSTOMER_RECOVERY_DISABLED"?"Recovery is disabled.": "Could not verify the result. Refresh and check the original case before retrying.");}
  finally{lock.current=false;setBusy(false);}
 }
 function retry(i:Issue){
  if(!i.retryable||!report?.recoveryEnabled)return;
  if(pending.current&&(pending.current.target!==i.target_id||pending.current.kind!==i.kind)){setError("Resolve the previous retry response first.");return;}
  if(!pending.current&&!window.confirm("Queue another read-only verification of the known provider record? This does not create a payment, issue a refund or force-release stock."))return;
  pending.current??={kind:i.kind,target:i.target_id,request:crypto.randomUUID()};
  void work(async()=>{const r=await post({action:"retry",...pending.current});if(r?.previewOnly!==true||r.accepted!==true)throw Error("PH_REQUEST_FAILED");pending.current=null;setNotice("Verification queued. Refresh for the provider-confirmed result.");await load(report.offset);});
 }
 return <section className="owner-card"><div className="owner-card-heading"><h2>Customer payment recovery</h2><span className="owner-status">Sandbox</span></div><p>Review outstanding payment and refund checks. Uncertain provider creation requires investigation; never force a replacement charge or refund.</p>
 <button className="owner-secondary" disabled={busy} onClick={()=>void work(async()=>{await Promise.all([refreshHealth(),load(0)]);})}>{busy?"Checking…":"Refresh recovery queue"}</button>
 {healthError&&<p role="status">{healthError}</p>}
 {health&&<div><h3>Payment recovery health</h3><p>Snapshot: {new Date(health.checkedAt).toLocaleString("en-US",{timeZone:"America/Chicago"})} CT</p>
 <div className="owner-metrics">{[["Queued",health.queued],["Due now",health.due],["Running",health.running],["Expired leases",health.expiredLeases],["Needs review",health.review],["Repeated attempts",health.retrying],["Oldest due (seconds)",health.oldestDueSeconds]].map(([label,value])=><div className="owner-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
 <p role="status">Scheduler dispatch: {health.scheduler==="recent"?"Recent execution (not proof of provider success)":health.scheduler==="unknown"?"Unverified":health.scheduler}. {health.lastSchedulerSuccess&&"Last successful dispatch: "+new Date(health.lastSchedulerSuccess).toLocaleString("en-US",{timeZone:"America/Chicago"})+" CT."}</p>
 {(!health.recoveryEnabled||health.scheduler!=="recent"||health.oldestDueSeconds>=180||health.expiredLeases>0||health.review>0||health.retrying>0)&&<p role="alert">Recovery needs attention. Verify the scheduler and original provider evidence; do not force a replacement transaction.</p>}</div>}
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {report&&<><div className="owner-metrics"><div className="owner-metric"><span>Outstanding cases</span><strong>{report.total}</strong></div><div className="owner-metric"><span>Needs review</span><strong>{report.reviewCount}</strong></div></div>
 <ReportBars title="Recovery queue triage" caption="All outstanding cases in the loaded report. Review cases may require human investigation; the remaining cases are not necessarily safe to retry." rows={[{label:"Needs review",value:report.reviewCount},{label:"Other outstanding cases",value:report.total-report.reviewCount}]}/>{!report.recoveryEnabled&&<p>Recovery worker disabled in database.</p>}
 {!report.items.length&&<p>No outstanding cases on this page.</p>}
 {report.items.map(i=><article className="owner-order-row" key={i.kind+":"+i.target_id}><div className="owner-card-heading"><strong>{i.kind==="payment"?"Payment":"Refund"} · {i.reservation_id.slice(0,8).toUpperCase()}</strong><span>{labels[i.state]}</span></div><p>{i.result_code?codes[i.result_code]??"Verification requires attention":"Awaiting verification"} · {i.attempts} attempts</p><small>{i.reservation_id}</small><p>{new Date(i.recorded_at).toLocaleString("en-US",{timeZone:"America/Chicago"})} CT</p>
 {i.retryable?<button type="button" disabled={busy||!report.recoveryEnabled} onClick={()=>retry(i)}>Retry provider verification</button>:i.state==="review"?<p>Manual review required. Compare the original reservation against the Stripe test dashboard; do not create a replacement transaction.</p>:null}</article>)}
 <div className="owner-order-actions"><button disabled={busy||report.offset===0} onClick={()=>void work(()=>load(report.offset-20))}>Previous</button><button disabled={busy||report.offset+20>=report.total} onClick={()=>void work(()=>load(report.offset+20))}>Next</button></div></>}
 </section>;
}

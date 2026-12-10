"use client";
import {useRef,useState} from "react";
import {dollars} from "../../lib/menu-v2";
import {isTestCheckoutUrl} from "../../lib/payment-contract";
type State="reserved"|"unstarted"|"creating"|"attached"|"paid"|"expired_unpaid"|"released";
type Result={id:string;state:State;subtotalCents:number;session:string|null;expiresAt:number|null;url?:string};
const states:Record<State,string>={reserved:"Stock reserved",unstarted:"Quote frozen",creating:"Session creation uncertain or in progress",attached:"Checkout open or awaiting verification",paid:"Test payment confirmed",expired_unpaid:"Verified unpaid · stock released",released:"Reservation released"};
const sid=/^cs_test_[A-Za-z0-9]+$/;
const errors:Record<string,string>={PH_V2_PAYMENT_DISABLED:"New test checkout is disabled.",PH_SANDBOX_ACCOUNT_UNVERIFIED:"Sandbox account could not be verified.",PH_RESERVATION_WINDOW:"Insufficient time remains for a new checkout.",PH_STRIPE_RECONCILIATION_REQUIRED:"Payment requires reconciliation. Use the same reservation and known test session.",PH_PAYMENT_REVIEW:"Payment requires manual review. Do not release stock or create another payment.",PH_OWNER_REQUIRED:"Owner session expired. Sign in again."};
export default function PaymentRehearsal({drop,id,onTerminal}:{drop:string;id:string;onTerminal:()=>void|Promise<void>}){
 const [result,setResult]=useState<Result|null>(null),[candidate,setCandidate]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[uncertain,setUncertain]=useState(false);
 const guard=useRef(false);
 async function act(action:"status"|"checkout"|"reconcile"){
  if(guard.current)return;
  if(action==="checkout"&&!window.confirm("Open a Stripe TEST checkout for this reservation? This is fictional zero-tax testing only. Do not use a real payment card."))return;
  guard.current=true;setBusy(true);setNotice("");
  if(action!=="status")setUncertain(true);
  try{
   const res=await fetch("/api/owner/menu-v2/payment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,drop,id,...(action==="reconcile"&&candidate&&!result?.session?{session:candidate}:{})}),cache:"no-store",signal:AbortSignal.timeout(65000)});
   const b=await res.json();if(!res.ok||b.ok!==true||b.previewOnly!==true)throw Error(res.status===403?"PH_OWNER_REQUIRED":b.code??"PH_V2_PAYMENT_UNCERTAIN");
   const r:Result=b.result;
   if(r?.id!==id||!Object.hasOwn(states,r.state)||!Number.isSafeInteger(r.subtotalCents)||r.subtotalCents<0||(r.session!==null&&!sid.test(r.session))||(r.url!==undefined&&(!r.session||!isTestCheckoutUrl(r.url,r.session))))throw Error("PH_V2_PAYMENT_UNCERTAIN");
   setResult(r);setUncertain(false);
   if(["paid","expired_unpaid","released"].includes(r.state)){setNotice(states[r.state]);await onTerminal();}
   else if(action==="reconcile")setNotice("Payment checked. No terminal result yet.");
  }catch(e){setResult(r=>r?{...r,url:undefined}:null);setNotice(errors[e instanceof Error?e.message:""]??"Outcome not verified. Check this same reservation before taking another action.");}
  finally{guard.current=false;setBusy(false);}
 }
 const terminal=result&&["paid","expired_unpaid","released"].includes(result.state);
 return <section className="ph-v2-drop-group" aria-label="Test payment"><h4>Test payment</h4><small className="muted">Sandbox only · no real customer order · fictional zero tax</small>
 <div><button type="button" disabled={busy} onClick={()=>void act("status")}>Check payment state</button></div>
 {result&&<><p><strong>{states[result.state]}</strong> · {dollars(result.subtotalCents)}</p>{result.session&&<p><small>{result.session}</small></p>}{result.expiresAt&&<p>Session expires {new Date(result.expiresAt*1000).toLocaleString("en-US",{timeZone:"America/Chicago"})} CT</p>}
 {!terminal&&!uncertain&&<button type="button" disabled={busy} onClick={()=>void act("checkout")}>{result.state==="attached"?"Recover test checkout":result.state==="creating"?"Retry same test checkout":"Open test checkout"}</button>}
 {!terminal&&["creating","attached"].includes(result.state)&&<>{!result.session&&<label>Known Stripe test session ID<input value={candidate} onChange={e=>setCandidate(e.target.value)} disabled={busy} maxLength={200}/></label>}<button type="button" disabled={busy||(!result.session&&!sid.test(candidate))} onClick={()=>void act("reconcile")}>Verify payment with Stripe</button></>}
 {!uncertain&&result.url&&result.session&&isTestCheckoutUrl(result.url,result.session)&&<p><a href={result.url} target="_blank" rel="noopener noreferrer">Continue to Stripe test checkout ↗</a></p>}
 </>}
 {notice&&<p role="status">{notice}</p>}
 {uncertain&&<p role="alert">Do not start a replacement payment. Check the original reservation.</p>}
 </section>;
}

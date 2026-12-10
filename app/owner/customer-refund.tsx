"use client";
import {useRef,useState} from "react";
import {dollars} from "../../lib/menu-v2";
type Refund={id:string;dropId:string;state:"none"|"approved"|"creating"|"attached"|"succeeded"|"review";amountCents:number;eligible:boolean;previewOnly:true};
const labels={none:"No refund approved",approved:"Approved · not sent",creating:"Provider outcome uncertain",attached:"Provider refund pending",succeeded:"Verified full test refund",review:"Manual review required"} as const;
export default function CustomerRefund({drop,id,total}:{drop:string;id:string;total:number}){
 const [state,setState]=useState<Refund|null>(null),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[pending,setPending]=useState<{request:string;reason:string}|null>(null);
 const guard=useRef(false);
 async function run(action:"read"|"approve"){
  if(guard.current)return;
  let command=pending;
  if(action==="approve"){
   if(!command){if(!state?.eligible||!reason.trim()||!window.confirm("Approve a full "+dollars(total)+" sandbox refund and stop fulfillment? This records approval for the separately enabled test refund worker."))return;command={request:crypto.randomUUID(),reason:reason.trim()};setPending(command);}
  }
  guard.current=true;setBusy(true);setError("");
  try{
   const response=await fetch("/api/owner/menu-v2/refund",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,drop,id,...(action==="approve"?command:{})}),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const b=await response.json(),r=b.result as Refund;
   if(!response.ok||!b.ok||r?.id!==id||r.dropId!==drop||r.previewOnly!==true||r.amountCents!==total||!Object.hasOwn(labels,r.state))throw Error("Refund approval could not be verified. Check the original order before retrying.");
   setState(r);if(action==="approve"||r.state!=="none")setPending(null);
  }catch(e){setError(e instanceof Error?e.message:"Refund approval unavailable.");}
  finally{guard.current=false;setBusy(false);}
 }
 return <section className="ph-v2-drop-group"><h4>Cancellation &amp; refund · sandbox</h4><p>Full refunds only, before preparation. Approved cancellations stop fulfillment; original stock stays allocated.</p><button disabled={busy} onClick={()=>void run("read")}>Check refund status</button>
 {error&&<p role="alert">{error}</p>}{state&&<p role="status"><strong>{labels[state.state]}</strong> · {dollars(total)}</p>}
 {((state?.eligible&&state.state==="none")||pending)&&<><label>Reason<input maxLength={200} value={reason} disabled={busy||!!pending} onChange={e=>setReason(e.target.value)}/></label><button disabled={busy||!reason.trim()} onClick={()=>void run("approve")}>{pending?"Retry exact approval":"Approve full test refund"}</button><p className="muted">The separately enabled test worker processes approved refunds. Check status for verified completion.</p></>}
 </section>;
}

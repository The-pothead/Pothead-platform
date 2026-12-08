"use client";
import {useRef,useState} from "react";
import type {FulfillmentState} from "./fulfill-v2";
const labels:Record<FulfillmentState,string>={confirmed:"Confirmed",preparing:"Preparing",ready:"Ready for pickup",collected:"Collected"};
type Transition={request:string;expected:FulfillmentState;next:FulfillmentState;verified:boolean};
export default function CustomerFulfill({drop,id,state,vehicle,disabled,onRefresh}:{drop:string;id:string;state:FulfillmentState;vehicle:string;disabled:boolean;onRefresh:()=>void}){
 const [verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[pending,setPending]=useState<Transition|null>(null);
 const guard=useRef(false);
 const next=state==="confirmed"?"preparing":state==="preparing"?"ready":state==="ready"?"collected":null;
 async function advance(){
  if(guard.current||disabled||!next||!vehicle||(state==="ready"&&!verified))return;
  if(!pending&&!window.confirm("Record "+labels[next].toLowerCase()+" for this customer test order?"))return;
  const t=pending??{request:crypto.randomUUID(),expected:state,next,verified:next==="collected"&&verified};
  setPending(t);guard.current=true;setBusy(true);setNotice("");
  try{
   const res=await fetch("/api/owner/demo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"menu_v2_customer_fulfill",drop,id,...t}),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const b=await res.json(),r=b.result;
   if(!res.ok||!b.ok||r?.id!==id||r.previewOnly!==true||r.scope!=="customer_test"||!Object.hasOwn(labels,r.state))throw Error("Outcome not verified. Refresh the kitchen or retry the same transition.");
   setPending(null);setVerified(false);setNotice("Recorded. Refreshing kitchen.");onRefresh();
  }catch(e){setNotice(e instanceof Error?e.message:"Outcome not verified.");}
  finally{guard.current=false;setBusy(false);}
 }
 return <section className="ph-v2-drop-group"><strong>{labels[state]}</strong>
 {state!=="collected"&&<>{state==="ready"&&<label><input type="checkbox" checked={verified} disabled={busy||disabled||!!pending||!vehicle} onChange={e=>setVerified(e.target.checked)}/> I matched {vehicle||"the pickup vehicle"} and this order.</label>}
 <button type="button" className="owner-secondary" disabled={disabled||busy||!vehicle||(state==="ready"&&!verified)} onClick={()=>void advance()}>{busy?"Saving…":pending?"Retry same transition":next==="preparing"?"Start preparation":next==="ready"?"Mark ready":"Mark collected"}</button></>}
 {state==="collected"&&<p>Test pickup complete.</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}

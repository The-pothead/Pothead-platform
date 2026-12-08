"use client";
import {useRef,useState} from "react";
export type FulfillmentState="confirmed"|"preparing"|"ready"|"collected";
const labels:Record<FulfillmentState,string>={confirmed:"Confirmed",preparing:"Preparing",ready:"Ready for pickup",collected:"Collected"};
const vehicles={white_pickup:"White pickup",blue_sedan:"Blue sedan",black_suv:"Black SUV"} as const;
type Vehicle=keyof typeof vehicles;
type Transition={request:string;expected:FulfillmentState;next:FulfillmentState;vehicle:Vehicle;verified:boolean};
export default function FulfillV2({drop,id,state,vehicle,disabled,onRefresh}:{drop:string;id:string;state:FulfillmentState;vehicle:Vehicle|null;disabled:boolean;onRefresh:()=>void}){
 const [choice,setChoice]=useState<Vehicle|"">(vehicle??""),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const pending=useRef<Transition|null>(null),guard=useRef(false);
 const next=state==="confirmed"?"preparing":state==="preparing"?"ready":state==="ready"?"collected":null;
 async function advance(){
  if(guard.current||disabled||!next||!choice||(state==="ready"&&!verified))return;
  if(!pending.current&&!window.confirm("Record "+labels[next].toLowerCase()+" for this fictional test order?"))return;
  const t=pending.current??{request:crypto.randomUUID(),expected:state,next,vehicle:choice,verified:next==="collected"&&verified};
  pending.current=t;guard.current=true;setBusy(true);setNotice("");
  try{
   const res=await fetch("/api/owner/demo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"menu_v2_fulfill",drop,id,...t}),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const b=await res.json(),r=b.result;
   if(!res.ok||!b.ok||r?.id!==id||r.previewOnly!==true||r.vehicle!==t.vehicle||!Object.hasOwn(labels,r.state))throw Error("Outcome not verified. Refresh the kitchen or retry the same transition.");
   pending.current=null;setVerified(false);setNotice("Recorded. Refreshing kitchen.");onRefresh();
  }catch(e){setNotice(e instanceof Error?e.message:"Outcome not verified.");}
  finally{guard.current=false;setBusy(false);}
 }
 return <section className="ph-v2-drop-group"><strong>{labels[state]}</strong>
 {state!=="collected"&&<>{state==="confirmed"?<label>Fictional pickup vehicle<select value={choice} disabled={busy||disabled||!!pending.current} onChange={e=>setChoice(e.target.value as Vehicle)}><option value="">Choose a test vehicle</option>{Object.entries(vehicles).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>:<p>Test vehicle: {vehicle?vehicles[vehicle]:"Unavailable"}</p>}
 {state==="ready"&&<label><input type="checkbox" checked={verified} disabled={busy||disabled||!!pending.current} onChange={e=>setVerified(e.target.checked)}/> I matched the fictional pickup vehicle and this order.</label>}
 <button type="button" className="owner-secondary" disabled={disabled||busy||!choice||(state==="ready"&&!verified)} onClick={()=>void advance()}>{busy?"Saving…":pending.current?"Retry same transition":next==="preparing"?"Start preparation":next==="ready"?"Mark ready":"Mark collected"}</button></>}
 {state==="collected"&&<p>Test pickup complete · {vehicle?vehicles[vehicle]:"Vehicle recorded"}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}

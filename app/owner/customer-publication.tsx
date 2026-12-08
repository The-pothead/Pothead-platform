"use client";
import {useRef,useState} from "react";
type State={dropId:string;revision:number|null;state:"unpublished"|"published"|"closed";planReady:boolean;taxReady:boolean;alreadyUsed:boolean;creationEnabled:boolean;acceptingOrders:boolean;previewOnly:true};
export default function CustomerPublication({drop,revision,blocked}:{drop:string;revision:number;blocked:boolean}){
 const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 async function run(action:"read"|"publish"|"close"){
  if(lock.current)return;
  if(action==="publish"&&!window.confirm("Publish this dedicated sandbox drop for customer test ordering? The menu and pickup schedule become immutable."))return;
  if(action==="close"&&!window.confirm("Permanently close customer ordering for this drop? Existing payment recovery remains available."))return;
  lock.current=true;setBusy(true);setError("");
  try{
   const response=await fetch("/api/owner/menu-v2/publication",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,drop,...(action==="publish"?{revision}:{})}),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const b=await response.json();
   if(!response.ok||!b.ok)throw Error(b.code??"PH_REQUEST_FAILED");
   const s=b.result as State;
   if(s?.dropId!==drop||s.previewOnly!==true||!["unpublished","published","closed"].includes(s.state))throw Error("PH_REQUEST_FAILED");
   setState(s);
  }catch(e){
   const code=e instanceof Error?e.message:"";
   setError(code==="PH_V2_CUSTOMER_DISABLED"?"Customer test ordering is disabled.":code==="PH_V2_DROP_ALREADY_USED"?"This drop has prior rehearsal or legacy activity. Create a new dedicated drop.":code==="PH_V2_TAX_POLICY_REQUIRED"?"Save the explicit fictional zero-tax policy before publishing.":code==="PH_STOCK_PLAN_REQUIRED"?"Save the stock allocation first.":code==="PH_MENU_V2_CONFLICT"?"Reload the latest saved menu revision.":"Publication could not be verified. Check status before retrying.");
  }finally{lock.current=false;setBusy(false);}
 }
 return <section className="ph-v2-drop-group"><h4>Customer ordering · sandbox</h4><button disabled={busy} onClick={()=>void run("read")}>{busy?"Checking…":"Check publication"}</button>{error&&<p role="alert">{error}</p>}
 {state&&<><p role="status"><strong>{state.state==="published"?"Published test menu":state.state==="closed"?"Customer ordering closed":"Not published"}</strong> · snapshot {state.revision??"—"}</p>
 {state.state==="unpublished"&&<><p>{state.alreadyUsed?"A new unused draft is required.":!state.planReady?"Save a stock allocation first.":!state.taxReady?"Save a fictional zero-tax policy, then refresh publication status.":!state.creationEnabled?"Customer creation is disabled.":"Ready for supervised test publication."}</p><button className="cta" disabled={busy||blocked||state.alreadyUsed||!state.planReady||!state.taxReady||!state.creationEnabled||state.revision!==revision} onClick={()=>void run("publish")}>Publish customer test menu</button></>}
 {state.state==="published"&&<><p>{state.acceptingOrders?"Sales window open":"Outside the sales window or customer creation disabled."}</p>{state.acceptingOrders&&<p><a href={"/menu?customer=1&drop="+drop} target="_blank" rel="noopener noreferrer">Open customer ordering ↗</a></p>}<button disabled={busy} onClick={()=>void run("close")}>Close customer ordering</button></>}
 {state.state==="closed"&&<p>This publication cannot reopen. Create a new drop for another sale.</p>}
 </>}
 </section>;
}

"use client";
import {useState,useRef} from "react";
type Readiness={isolated:boolean;stripeKey:boolean;signingKey:boolean;databaseKey:boolean;workerToken:boolean;transport:boolean;webhook:boolean;checkout:boolean;refund:boolean;manual:boolean};
export default function SandboxReadiness(){
 const [data,setData]=useState<Readiness|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const guard=useRef(false);
 async function request(action?:"verify"|"payment"|"refund"){
  if(guard.current)return;
  guard.current=true;setBusy(true);setMsg("");
  try{
   const r=await fetch("/api/owner/sandbox",action?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action})}:{cache:"no-store"});
   const b=await r.json();if(!r.ok||!b.ok)throw Error(r.status===403?"Owner session expired or unauthorized.":b.code??"Sandbox unavailable.");
   if(action==="verify")setMsg("Stripe sandbox: "+(b.result.stripeAccountVerified?"VERIFIED":"NOT VERIFIED")+" · Preview database: "+(b.result.databaseVerified?"VERIFIED":"NOT VERIFIED")+". No payment or refund was submitted.");
   else if(action)setMsg("Manual "+action+" recovery result: "+JSON.stringify(b.result)+". Refresh the payment report to see current ledger state.");
   else{setData(b.readiness);setMsg("Configuration checked. No credentials revealed or network payment requests made.");}
  }catch(e){setMsg(e instanceof Error?e.message:"Sandbox unavailable.");}finally{guard.current=false;setBusy(false);}
 }
 return <section className="owner-card"><h2>Sandbox readiness</h2><p className="muted">Checks configuration presence and format only. Green checks do not verify Stripe credentials, database gates, webhook delivery or actual payment connectivity.</p><button className="cta" disabled={busy} onClick={()=>request()}>Check sandbox configuration</button>
 {data&&<><div className="menu">{([["Isolated preview",data.isolated],["Stripe test key",data.stripeKey],["Webhook signing secret",data.signingKey],["Preview database secret",data.databaseKey],["Worker token (scheduler)",data.workerToken],["Worker configuration",data.transport],["Webhook intake configuration (optional for supervised test)",data.webhook],["Checkout environment gate",data.checkout],["Refund environment gate",data.refund],["Manual recovery gate",data.manual]] as [string,boolean][]).map(([label,ok])=><article className="item" key={label}><h3>{label}</h3><p>{ok?"Configured":"Not configured / disabled"}</p></article>)}</div><button disabled={busy||!data.stripeKey||!data.databaseKey} onClick={()=>request("verify")}>Verify both sandbox connections</button><p>Manual recovery processes at most one job. Use only with fictional sandbox orders; no scheduled execution is configured.</p><button disabled={busy||!data.manual} onClick={()=>request("payment")}>Run one payment recovery job</button><button disabled={busy||!data.manual||!data.refund} onClick={()=>{if(window.confirm("Process one previously approved test refund job?"))request("refund");}}>Run one refund recovery job</button></>}
 <p role="status">{msg}</p></section>;
}

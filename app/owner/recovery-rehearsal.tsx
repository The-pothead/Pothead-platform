"use client";
import {useRef,useState} from "react";
export default function RecoveryRehearsal(){
 const [order,setOrder]=useState(""),[email,setEmail]=useState(""),[link,setLink]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const guard=useRef(false);
 async function prepare(){
  if(guard.current)return;guard.current=true;setBusy(true);setLink("");setMessage("");
  try{
   const r=await fetch("/api/owner/recovery-rehearsal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({order:order.trim(),email:email.trim()}),cache:"no-store"});
   const b=await r.json();if(!r.ok||!b.ok||typeof b.link!=="string")throw Error("unavailable");
   const u=new URL(b.link);if(u.origin!==window.location.origin||u.pathname!=="/guest/recover"||u.search||!/^#token=[a-f0-9]{64}$/.test(u.hash))throw Error("invalid link");
   setLink(u.href);setMessage("Fictional rehearsal link ready. Expires in 15 minutes; single use. No email sent.");
  }catch{setMessage("Rehearsal unavailable. Check the exact fictional order reference, original email, enabled test gate and cooldown.");}
  finally{guard.current=false;setBusy(false);}
 }
 return <details className="owner-card"><summary>Receipt recovery rehearsal</summary><p className="muted">Owner diagnostic only. Use a completed sandbox payment with the original @example.invalid address. No email is sent. Do not use real customer details.</p><label>Order reference<input value={order} disabled={busy} onChange={e=>{setOrder(e.target.value);setLink("");}} maxLength={36}/></label><label>Original fictional email<input type="email" value={email} disabled={busy} onChange={e=>{setEmail(e.target.value);setLink("");}} maxLength={254}/></label><button className="owner-secondary" disabled={busy||!/^[a-f0-9-]{36}$/i.test(order.trim())||!/^[A-Za-z0-9._+-]+@example\.invalid$/.test(email.trim())} onClick={()=>void prepare()}>{busy?"Preparing…":"Prepare fictional recovery link"}</button>{message&&<p role="status">{message}</p>}{link&&<><label>One-time rehearsal link<input readOnly value={link} onFocus={e=>e.target.select()}/></label><p>Copy into a separate private browser window. Confirm the recovered receipt matches the original, refresh, then remove saved access. Do not share this link with anyone else.</p><button className="owner-secondary" onClick={()=>{setLink("");setMessage("Link hidden. It remains usable until redeemed or expired.");}}>Hide link</button></>}</details>;
}

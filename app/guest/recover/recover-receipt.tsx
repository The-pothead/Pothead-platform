"use client";
import {useState,useRef,useEffect,useCallback} from "react";
import type {Receipt} from "../../../lib/checkout-confirmation";
import OrderSummary from "../checkout/order-summary";
async function request(action:"redeem"|"read"|"forget",token?:string){
 const r=await fetch("/api/guest/recovery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...(token?{token}:{})}),cache:"no-store"});
 const b=await r.json();if(!r.ok||!b.ok)throw Error("Recovery unavailable");return b;
}
export default function RecoverReceipt(){
 const [ready,setReady]=useState(false),[hasLink,setHasLink]=useState(false),[busy,setBusy]=useState(false),[receipt,setReceipt]=useState<Receipt|null>(null),[message,setMessage]=useState("");
 const token=useRef(""),guard=useRef(false);
 const refresh=useCallback(async()=>{if(guard.current)return;guard.current=true;setBusy(true);setMessage("");setReceipt(null);
  try{const b=await request("read");setReceipt(b.receipt??null);}catch{setMessage("This saved receipt is unavailable or expired. Contact the owner for help.");}
  finally{guard.current=false;setBusy(false);}
 },[]);
 useEffect(()=>{let active=true;void Promise.resolve().then(async()=>{
  if(!active)return;
  const hash=window.location.hash;
  if(hash){const match=/^#token=([a-f0-9]{64})$/.exec(hash);token.current=match?.[1]??"";window.history.replaceState(null,"",window.location.pathname);setHasLink(!!token.current);if(!match)setMessage("This recovery link is invalid.");}
  setReady(true);if(!hash&&!token.current)await refresh();
 });return ()=>{active=false;};},[refresh]);
 async function redeem(){if(!token.current||guard.current)return;guard.current=true;setBusy(true);setMessage("");setReceipt(null);
  const secret=token.current;token.current="";setHasLink(false);
  try{await request("redeem",secret);const b=await request("read");if(!b.receipt)throw Error("missing receipt");setReceipt(b.receipt);}
  catch{setMessage("This link could not be verified. It may have expired or already been used. Check saved receipt access before requesting another link.");}
  finally{guard.current=false;setBusy(false);}
 }
 async function forget(){if(guard.current)return;guard.current=true;setBusy(true);setReceipt(null);setMessage("");try{await request("forget");setMessage("Saved receipt access cleared from this browser.");}catch{setMessage("Unable to clear saved access. Clear browser site data if needed.");}finally{guard.current=false;setBusy(false);}}
 return <div aria-busy={busy}>{!ready?<p role="status">Checking recovery link…</p>:hasLink?<><h2>Open your receipt</h2><p>Confirm to use this one-time link. It allows receipt viewing only, not payments or changes to the order.</p><button className="cta" disabled={busy} onClick={()=>void redeem()}>View receipt</button></>:receipt?<><OrderSummary receipt={receipt} busy={busy} refresh={()=>void refresh()}/><p className="muted">Recovered receipt · read-only access.</p><button disabled={busy} onClick={()=>void forget()}>Remove saved receipt from this browser</button></>:<><h2>Receipt recovery</h2><p>Open a valid recovery link to view your receipt. Recovery link delivery is not yet available in this preview. Contact the owner for missing orders.</p><button disabled={busy} onClick={()=>void refresh()}>{busy?"Checking…":"Check saved receipt"}</button></>}{message&&<p className="ph-feedback" role="status">{message}</p>}</div>;
}

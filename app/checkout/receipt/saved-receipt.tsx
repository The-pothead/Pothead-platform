"use client";
import {useEffect,useRef,useState} from "react";
import {customerPost,readReceiptAccess,type CustomerTracking} from "../../../lib/customer-checkout-ui";
import CustomerTrackingPanel from "../customer-tracking";
export default function SavedReceipt(){
 const [data,setData]=useState<CustomerTracking|null>(null),[expires,setExpires]=useState(0),[input,setInput]=useState(""),[code,setCode]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const lock=useRef(false);
 const [loaded,setLoaded]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  customerPost("receipt",{action:"read"},controller.signal).then(v=>{const r=readReceiptAccess(v);if(!controller.signal.aborted){setData(r.receipt);setExpires(r.expiresAt);}}).catch(()=>{}).finally(()=>{if(!controller.signal.aborted)setLoaded(true);});
  return()=>controller.abort();
 },[]);
 async function action(a:"redeem"|"reveal"){
  if(lock.current||!loaded)return;lock.current=true;setBusy(true);setError("");setNotice("");setCode("");
  try{
   const raw=await customerPost("receipt",a==="redeem"?{action:a,code:input.trim()}:{action:a});
   const r=readReceiptAccess(raw);setData(r.receipt);setExpires(r.expiresAt);setInput("");
   if(a==="reveal"){const v=(raw as {code?:unknown}).code;if(typeof v!=="string"||v.length!==101||!v.startsWith(r.receipt.id+"."))throw Error("Invalid code");setCode(v);}
  }catch{setError("Receipt access could not be verified. Use the original saved recovery code before it expires.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="ph-customer-checkout ph-saved-receipt"><header className="ph-recovery-heading"><p className="eyebrow">THE POTHEAD / ORDER RECORD</p><h1 id="saved-receipt-heading" tabIndex={-1}>My saved receipt</h1><p>Sandbox receipt access only. This cannot place an order or change a payment.</p></header>{!data&&<div className="ph-recovery-empty" role="status"><strong>{loaded?"No verified receipt open":"Checking for your saved receipt…"}</strong><p>{loaded?"Enter your private recovery code below to open a receipt.":"We are checking receipt access in this browser."}</p></div>}
 {data&&<><CustomerTrackingPanel key={data.id} id={data.id} dropId={data.dropId} receiptOnly/><section className="ph-custom-section ph-recovery-access"><h2>Keep your receipt</h2><p>Access expires {new Date(expires*1000).toLocaleDateString("en-US",{timeZone:"America/Chicago"})}.</p><button className="ph-secondary" disabled={!loaded||busy} onClick={()=>void action("reveal")}>Show recovery code</button>{code&&<div className="ph-recovery-private"><p>Keep this code private. Anyone with it can view this receipt until it expires.</p><input aria-label="Private receipt recovery code" readOnly value={code} onFocus={e=>e.currentTarget.select()}/><button disabled={busy} onClick={async()=>{try{await navigator.clipboard.writeText(code);setNotice("Copied. Store it securely.");}catch{setNotice("Select and copy the code manually.");}}}>Copy code</button><button onClick={()=>{setCode("");setNotice("");}}>Hide code</button>{notice&&<p role="status">{notice}</p>}</div>}</section></>}
 <form className="ph-custom-section ph-recovery-form" onSubmit={e=>{e.preventDefault();void action("redeem");}}><h2>Recover a saved receipt</h2><label>Private recovery code<input aria-label="Private recovery code" type="password" autoComplete="off" spellCheck={false} autoCapitalize="none" value={input} maxLength={101} required onChange={e=>setInput(e.target.value)}/></label><button className="cta" disabled={!loaded||busy||input.trim().length!==101}>{!loaded?"Checking access…":"Open receipt"}</button>{error&&<p role="alert">{error}</p>}</form>
 </section>;
}

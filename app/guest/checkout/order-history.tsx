"use client";
import {useEffect,useState,useCallback,useRef} from "react";
import type {Receipt} from "../../../lib/checkout-confirmation";
import {orderPresentation,pickupWindow} from "../../../lib/order-presentation";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
export default function OrderHistory({currentOrder}:{currentOrder?:string}){
 const [receipts,setReceipts]=useState<Receipt[]>([]),[state,setState]=useState<"loading"|"ready"|"error">("loading");
 const sequence=useRef(0);
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  const seq=++sequence.current;setState("loading");setReceipts([]);
  try{const r=await fetch("/api/guest/history",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",cache:"no-store",signal});const b=await r.json();if(!r.ok||!b.ok||!Array.isArray(b.receipts))throw Error("history");
   if(signal?.aborted||seq!==sequence.current)return;
   setReceipts(b.receipts);setState("ready");
  }catch{if(!signal?.aborted&&seq===sequence.current)setState("error");}
 },[]);
 useEffect(()=>{const controller=new AbortController();void Promise.resolve().then(()=>{if(!controller.signal.aborted)return refresh(controller.signal);});return ()=>controller.abort();},[refresh]);
 const previous=receipts.filter(r=>r.orderId!==currentOrder);
 return <section className="ph-history" aria-label="Order history"><div className="ph-history-heading"><h3>Recent orders</h3><button disabled={state==="loading"} onClick={()=>void refresh()}>Refresh</button></div><p className="muted">Receipts linked to this browser, up to 20 from the past 30 days. Availability depends on your saved browser session.</p>
 {state==="loading"?<p role="status">Loading order history…</p>:state==="error"?<p role="status">Order history is unavailable. Try refreshing. If you cleared your browser data, contact the owner for help.</p>:previous.length===0?<p>No other receipts saved on this browser.</p>:previous.map(r=>{const status=orderPresentation(r.status),pickup=pickupWindow(r.pickupStartsAt,r.pickupEndsAt);return <details className="ph-history-receipt" key={r.orderId}><summary><span><strong>{r.drop}</strong><small>{pickup?.day??"Pickup date unavailable"} · {status.title}</small></span><strong>{money(r.netPaidCents??r.subtotalCents)}</strong></summary><div className="ph-history-body">{r.lines.map((l,i)=><p key={i}><span>{l.quantity} × {l.name}</span><strong>{money(l.quantity*l.unitCents)}</strong></p>)}<p><span>Original payment</span><strong>{money(r.subtotalCents)}</strong></p>{(r.refundedCents??0)>0&&<p><span>Verified refunds</span><strong>−{money(r.refundedCents!)}</strong></p>}{(r.pendingRefundCents??0)>0&&<p><span>Pending refund (not deducted)</span><strong>{money(r.pendingRefundCents!)}</strong></p>}<p><span>Net paid</span><strong>{money(r.netPaidCents??r.subtotalCents)}</strong></p><small className="ph-reference">Reference: {r.orderId}</small></div></details>;})}
 <p className="muted">For privacy, older receipts cannot be edited here. Orders from another device or an expired session may need owner assistance.</p></section>;
}

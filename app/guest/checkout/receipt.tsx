"use client";
import {useEffect,useState,useRef,useCallback} from "react";
import type {Receipt} from "../../../lib/checkout-confirmation";
const storageKey="pothead-owner-test-checkout-v1";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const fmt=(s:string)=>new Date(s).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})+" CT";
export default function CheckoutReceipt(){
 const [receipt,setReceipt]=useState<Receipt|null>(null),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 const guard=useRef(false);
 const check=useCallback(async()=>{
  if(guard.current)return;guard.current=true;
  try{
   const saved=sessionStorage.getItem(storageKey);
   if(!saved){setMsg("No checkout saved in this browser tab.");return;}
   const hold=JSON.parse(saved).key;
   setBusy(true);
   const r=await fetch("/api/guest/checkout/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({hold})});
   const b=await r.json();if(!r.ok||!b.ok)throw Error(r.status===403?"Sign in again to check your test payment.":"Confirmation unavailable. Keep your saved request and check again.");
   if(b.result.reservationId!==hold)throw Error("Confirmation did not match the saved reservation.");
   setReceipt(b.result.receipt??null);
   setMsg(b.result.review?"Payment needs review. Do not start another checkout.":b.result.receipt?b.result.receipt.status==="cancelled"?"Your order has been cancelled.": "Payment verified. Your test order is recorded.":b.result.state==="released"?"Reservation released. No order confirmed.":"Payment not confirmed yet. Keep your saved checkout.");
  }catch(e){setMsg(e instanceof Error?e.message:"Unable to check payment.");}finally{guard.current=false;setBusy(false);}
 },[]);
 useEffect(()=>{void Promise.resolve().then(check);},[check]);
 return <section className="checkout"><h2>{receipt?receipt.status==="cancelled"?"Order cancelled":"Your order receipt":"Your order status"}</h2><p role="status">{msg}</p>{receipt&&<div className="notice"><p>Sandbox receipt · no real money</p><p>{receipt.orderId}</p><p>{receipt.drop}</p>{receipt.status!=="cancelled"&&<p>Pickup: {fmt(receipt.pickupStartsAt)} – {fmt(receipt.pickupEndsAt)}</p>}{receipt.lines.map((l,i)=><p key={i}>{l.quantity} × {l.name} · {money(l.unitCents*l.quantity)}</p>)}<p>Original payment: {money(receipt.subtotalCents)}</p>{receipt.refundedCents!==undefined&&<><p>Verified refunds: {money(receipt.refundedCents)}</p>{(receipt.pendingRefundCents??0)>0&&<p>Refunds awaiting verification: {money(receipt.pendingRefundCents!)}</p>}<h3>Net paid: {money(receipt.netPaidCents!)}</h3></>}<p>Fulfillment: {receipt.status}</p></div>}<button className="cta" disabled={busy} onClick={check}>{busy?"Checking…":"Check saved payment"}</button><p className="muted">Confirmation comes from Stripe and the order ledger, not the return URL. Keep the saved request until confirmed.</p></section>;
}

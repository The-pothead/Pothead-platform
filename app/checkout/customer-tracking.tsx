"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {dollars} from "../../lib/menu-v2";
import {orderCharacterMoment} from "../../lib/characters";
import {CharacterMomentPanel} from "../brand-art";
import {checkoutMessage,customerPost,fulfillmentSteps,pickupTime,readCustomerTracking,readReceiptAccess,type CustomerTracking} from "../../lib/customer-checkout-ui";
const labels={confirmed:"Order confirmed",preparing:"Getting loaded",ready:"Ready for pickup",collected:"Order collected"} as const;
export default function CustomerTrackingPanel({id,dropId,receiptOnly=false}:{id:string;dropId:string;receiptOnly?:boolean}){
 const [data,setData]=useState<CustomerTracking|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const latest=useRef<CustomerTracking|null>(null);
 const [saved,setSaved]=useState(false),[saveError,setSaveError]=useState("");
 useEffect(()=>{
  const controller=new AbortController();let stopped=false,attempts=0,timer:ReturnType<typeof setTimeout>|undefined;
  async function load(){
   setBusy(true);
   try{
    const next=receiptOnly?readReceiptAccess(await customerPost("receipt",{action:"read"},controller.signal)).receipt:readCustomerTracking(await customerPost("tracking",{id},controller.signal),id,dropId);
    if(next.id!==id||next.dropId!==dropId)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
    if(stopped)return;
    if(latest.current&&fulfillmentSteps.indexOf(next.state)<fulfillmentSteps.indexOf(latest.current.state))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
    latest.current=next;setData(next);setError("");
    if(next.state==="collected"||next.refundState==="succeeded")return;
   }catch(e){if(stopped)return;setError(checkoutMessage(e instanceof Error?e.message:""));if(e instanceof Error&&e.message==="PH_CHECKOUT_SESSION_REQUIRED")return;}
   finally{if(!stopped)setBusy(false);}
   if(!stopped&&++attempts<60)timer=setTimeout(load,15000);
  }
  void load();return()=>{stopped=true;controller.abort();if(timer)clearTimeout(timer);};
 },[id,dropId,refresh,receiptOnly]);
 useEffect(()=>{
  if(receiptOnly||!data||saved)return;
  const controller=new AbortController();let stopped=false;
  customerPost("receipt",{action:"issue",id},controller.signal).then(v=>{const r=readReceiptAccess(v);if(r.receipt.id!==id)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");if(!stopped){setSaved(true);setSaveError("");}}).catch(()=>{if(!stopped)setSaveError("Receipt access could not be saved. Refresh while your checkout is still active.");});
  return()=>{stopped=true;controller.abort();};
 },[id,data,saved,receiptOnly,refresh]);
 const cancelled=!!data?.refundState&&data.refundState!=="none";
 const index=data?fulfillmentSteps.indexOf(data.state):-1;
 const moment=data?orderCharacterMoment(data.state,{verified:true,uncertain:!!error||busy,refundState:data.refundState}):null;
 const headline=cancelled?data?.refundState==="succeeded"?"Order cancelled · refunded":data?.refundState==="review"?"Refund under review":"Cancellation pending":data?labels[data.state]:"Checking your order";
 const instruction=data?.state==="confirmed"?"Follow this page for preparation updates.":data?.state==="preparing"?"Your order is being prepared. Check back for the ready-for-pickup status.":data?.state==="ready"?"Arrive during your pickup window. Our team will identify your vehicle using your saved pickup details.":data?.state==="collected"?"Your order has been collected. Your receipt is available below.":"";
 return <section className="ph-tracking ph-order-experience" aria-label="Order tracking">
  <div className="ph-order-status-card" data-state={cancelled?"cancelled":error?"uncertain":data?.state??"loading"}>
   <div className="ph-order-status-label"><span>{error?"STATUS UNAVAILABLE":cancelled?"ORDER UPDATE":data?"VERIFIED ORDER STATUS":"CHECKING ORDER"}</span>{data&&!error&&!cancelled&&<span className="ph-order-status-mark" aria-hidden="true">✓</span>}</div>
   <h2>{error&&data?"Last recorded: "+headline:headline}</h2><p className="ph-order-sandbox">Sandbox only · no real food order or charge.</p>
   {error&&<p className="ph-order-status-error" role="alert">{error}</p>}{!data&&!error&&<p role="status">Retrieving your verified order details…</p>}
   {data&&cancelled&&!error&&<p role="status">{data.refundState==="succeeded"?"Full test refund verified.":"Cancellation approved. Refund completion has not been verified. Do not place a replacement payment for this order."}</p>}
   {data&&!cancelled&&!error&&<p>{instruction}</p>}{moment&&<CharacterMomentPanel moment={moment}/>}
  </div>
  {data&&<>
   {!cancelled&&<section className="ph-custom-section ph-order-timeline"><h3>Order progress</h3>{error&&<p className="muted">Last recorded steps, not a fresh status.</p>}<ol aria-label="Order progress" className="ph-tracking-steps">{fulfillmentSteps.map((s,i)=><li key={s} data-complete={i<index} aria-current={!error&&i===index?"step":undefined}><span aria-hidden="true">{i<index?"✓":i+1}</span><div><strong>{labels[s]}</strong><small>{i<index?"Completed":i===index?error?"Last recorded":"Current status":"Upcoming"}</small></div></li>)}</ol></section>}
   <section className="ph-custom-section ph-order-pickup"><p className="eyebrow">{cancelled||data.state==="collected"?"ORDER RECORD":error?"LAST RECORDED WINDOW":"CURBSIDE PICKUP"}</p><h3>{cancelled||data.state==="collected"?"Original pickup window":"Your pickup window"}</h3><div className="ph-order-window"><time dateTime={data.pickupAt}>{pickupTime(data.pickupAt)}</time><small>Until <time dateTime={data.pickupEndsAt}>{pickupTime(data.pickupEndsAt)}</time></small></div><div className="ph-order-reference"><span>Order reference</span><strong>{id.slice(0,8).toUpperCase()}</strong></div></section>
   <section className="ph-custom-section ph-order-receipt"><div className="ph-order-receipt-head"><div><p className="eyebrow">DIGITAL TEST RECEIPT</p><h3>Your receipt</h3></div><div><small>{cancelled?"Original total":"Test total"}</small><strong>{dollars(data.totalCents)}</strong></div></div>{cancelled&&<p className="muted">Amounts below are from the original payment.</p>}<details open={receiptOnly?true:undefined}><summary>View itemized test receipt</summary><dl>{data.lines.map(l=><div key={l.id} className="ph-receipt-line"><dt>{l.label}</dt><dd>{dollars(l.cents)}</dd></div>)}<div className="ph-receipt-line"><dt>Subtotal</dt><dd>{dollars(data.subtotalCents)}</dd></div><div className="ph-receipt-line"><dt>Test tax</dt><dd>{dollars(data.taxCents)}</dd></div><div className="ph-receipt-line ph-receipt-grand-total"><dt>{cancelled?"Original total":"Total"}</dt><dd>{dollars(data.totalCents)}</dd></div></dl></details></section>
  </>}
  <div className="ph-order-tools"><p className="muted" role="status">{data?"Last recorded update: "+pickupTime(data.updatedAt):"Awaiting verified status."}{busy&&data?" · Checking…":""}</p><button className="ph-secondary" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>{busy?"Checking…":"Refresh order status"}</button>{!receiptOnly&&saved&&<Link className="ph-primary" href="/checkout/receipt">Open saved receipt or copy recovery code <span aria-hidden="true">→</span></Link>}{saveError&&<p role="alert">{saveError}</p>}</div>
 </section>;
}

import type {ReactNode} from "react";
import {CharacterMomentPanel} from "../../brand-art";
import {orderCharacterMoment} from "../../../lib/characters";
import type {Receipt} from "../../../lib/checkout-confirmation";
import {ORDER_STEPS,orderPresentation,pickupWindow} from "../../../lib/order-presentation";
const money=(cents:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
export default function OrderSummary({receipt,busy,refresh,trackingActive=false,updated="",trackingError=false,pickupDetails,uncertain=false}:{receipt:Receipt;busy:boolean;refresh:()=>void;trackingActive?:boolean;updated?:string;trackingError?:boolean;pickupDetails?:ReactNode;uncertain?:boolean}){
 const status=orderPresentation(receipt.status),window=pickupWindow(receipt.pickupStartsAt,receipt.pickupEndsAt);
 const moment=orderCharacterMoment(receipt.status,{verified:true,uncertain:uncertain||trackingError||busy,pendingRefundCents:receipt.pendingRefundCents,refundedCents:receipt.refundedCents});
 return <article className="ph-order-summary">
  <section className="ph-status-panel" aria-label="Order status"><p className="eyebrow">ORDER STATUS</p><div className="ph-section-lockup"><div aria-live="polite" aria-atomic="true"><h2>{status.title}</h2><p>{status.message}</p></div></div>
   {status.index>=0&&<ol className="ph-fulfillment-track" aria-label="Fulfillment progress">{ORDER_STEPS.map((s,i)=><li key={s.id} data-state={i<status.index?"done":i===status.index?"current":"next"} aria-current={i===status.index?"step":undefined}><span className="ph-track-dot" aria-hidden="true">{i<status.index?"✓":i+1}</span><span>{s.label}</span></li>)}</ol>}
   {moment&&<CharacterMomentPanel moment={moment}/>}
   <div className="ph-tracking-meta"><span>{updated?"Last checked "+new Date(updated).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"})+" CT":""}{trackingActive?" · Updates every 30 seconds while visible":""}</span><button className="ph-status-refresh" disabled={busy} onClick={refresh}>{busy?"Working…":"Refresh status"}</button></div>{trackingError&&<p className="notice" role="status">Automatic update unavailable. Showing the last verified receipt. Refresh status to check for changes.</p>}
  </section>
  {status.active&&<section className="ph-pickup-card"><p className="eyebrow">CURBSIDE PICKUP</p><h3>{window?.day??"Pickup time unavailable"}</h3>{window&&<p className="ph-pickup-time">{window.time}</p>}<p>{receipt.drop}</p><p className="muted">Arrive in your listed vehicle during this pickup window.</p></section>}
  {status.active&&pickupDetails}
  <section className="ph-receipt"><h3>Order details</h3><div className="ph-receipt-lines">{receipt.lines.map((line,i)=><div key={i}><span>{line.quantity} × {line.name}</span><strong>{money(line.quantity*line.unitCents)}</strong></div>)}</div><dl className="ph-receipt-totals"><div><dt>Original payment</dt><dd>{money(receipt.subtotalCents)}</dd></div>{(receipt.refundedCents??0)>0&&<div><dt>Verified refunds</dt><dd>−{money(receipt.refundedCents!)}</dd></div>}{(receipt.pendingRefundCents??0)>0&&<div><dt>Refund pending (not deducted)</dt><dd>{money(receipt.pendingRefundCents!)}</dd></div>}<div className="ph-net-paid"><dt>Net paid</dt><dd>{money(receipt.netPaidCents??receipt.subtotalCents)}</dd></div></dl><details className="ph-order-reference"><summary>Order reference</summary><p className="ph-reference">{receipt.orderId}</p></details></section>
 </article>;
}

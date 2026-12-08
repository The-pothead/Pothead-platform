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
 return <section className="ph-custom-section ph-tracking">
  <h2>{cancelled?data?.refundState==="succeeded"?"Order cancelled · refunded":data?.refundState==="review"?"Refund under review":"Cancellation pending":data?labels[data.state]:"Checking your order"}</h2>
  <p className="muted">Test payment verified · no real food order.</p>
  {error&&<p role="alert">{error}</p>}
  {data&&<><p><strong>Pickup:</strong> {pickupTime(data.pickupAt)} – {pickupTime(data.pickupEndsAt)}</p><p>Reference: <strong>{id.slice(0,8).toUpperCase()}</strong></p>{cancelled?<p role="status">{data.refundState==="succeeded"?"Full test refund verified.": "Cancellation approved. Refund completion has not been verified. Do not place a replacement payment for this order."}</p>:<ol aria-label="Order progress" className="ph-tracking-steps">{fulfillmentSteps.map((s,i)=><li key={s} data-complete={i<=index} aria-current={i===index?"step":undefined}><span aria-hidden="true">{i<=index?"✓":i+1}</span>{labels[s]}</li>)}</ol>}<p className="muted" role="status">Last recorded update: {pickupTime(data.updatedAt)}</p><details><summary>View itemized test receipt</summary><dl>{data.lines.map(l=><div key={l.id} className="ph-receipt-line"><dt>{l.label}</dt><dd>{dollars(l.cents)}</dd></div>)}<div className="ph-receipt-line"><dt>Subtotal</dt><dd>{dollars(data.subtotalCents)}</dd></div><div className="ph-receipt-line"><dt>Test tax</dt><dd>{dollars(data.taxCents)}</dd></div><div className="ph-receipt-line"><dt>Total</dt><dd>{dollars(data.totalCents)}</dd></div></dl></details></>}
  {moment&&<CharacterMomentPanel moment={moment}/>}
  {!receiptOnly&&saved&&<p><Link href="/checkout/receipt">Open saved receipt or copy recovery code</Link></p>}{saveError&&<p role="alert">{saveError}</p>}
  <button className="ph-back" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>{busy?"Checking…":"Refresh order status"}</button>
 </section>;
}

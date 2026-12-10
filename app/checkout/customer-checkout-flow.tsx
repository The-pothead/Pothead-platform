"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {NAVIGATION_CHECK} from "../explore-nav";
import CustomerTrackingPanel from "./customer-tracking";
import {MascotPortrait} from "../brand-art";
import {dollars} from "../../lib/menu-v2";
import type {MenuV2QuoteRequest} from "../../lib/menu-v2-quote-request";
import type {PickupDetails} from "../../lib/customer-pickup-details";
import {checkoutMessage,customerPost,pickupTime,readCustomerPayment,readOwnedReservation,type CustomerMenuHints,type OwnedReservation,type CustomerPaymentStatus} from "../../lib/customer-checkout-ui";
import {PAYMENT_STATUS_MAX_CHECKS,paymentStatusDelay} from "../../lib/customer-status-poll";

const empty:PickupDetails={name:"",phone:"",color:"",make:"",model:""};
const isPending=(p:CustomerPaymentStatus|null)=>p?.state==="creating"||p?.state==="attached";
const isTerminal=(p:CustomerPaymentStatus|null)=>p?.state==="paid"||p?.state==="expired_unpaid"||p?.state==="released";
const message=(e:unknown)=>checkoutMessage(e instanceof Error?e.message:"");
function readDetails(v:unknown):PickupDetails|null{
 if(v===null)return null;
 if(!v||typeof v!=="object")throw Error("PH_INVALID_PICKUP_DETAILS");
 const b=v as Record<string,unknown>;
 if(!["name","phone","color","make","model"].every(k=>typeof b[k]==="string"))throw Error("PH_INVALID_PICKUP_DETAILS");
 return {name:b.name as string,phone:b.phone as string,color:b.color as string,make:b.make as string,model:b.model as string};
}
export default function CustomerCheckoutFlow({request,hints,localSubtotal,onBack,onReservationAttempt}:{request?:MenuV2QuoteRequest;hints?:CustomerMenuHints;localSubtotal?:number;onBack?:()=>void;onReservationAttempt?:()=>void}){
 const [slot,setSlot]=useState(""),[reservation,setReservation]=useState<OwnedReservation|null>(null),[payment,setPayment]=useState<CustomerPaymentStatus|null>(null),[details,setDetails]=useState<PickupDetails>(empty),[hasDetails,setHasDetails]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[attempted,setAttempted]=useState(false),[loaded,setLoaded]=useState(false);
 const lock=useRef(false),requestId=useRef<string|null>(null),heading=useRef<HTMLHeadingElement>(null);
 const pollBudget=useRef({id:"",checks:0,lastStarted:0});
 const [savedDetails,setSavedDetails]=useState<PickupDetails>(empty);
 const unsavedDetails=payment?.state==="reserved"&&(Object.keys(details) as (keyof PickupDetails)[]).some(key=>details[key]!==savedDetails[key]);
 useEffect(()=>{const protect=(event:Event)=>{if(unsavedDetails)event.preventDefault();};window.addEventListener(NAVIGATION_CHECK,protect);return ()=>window.removeEventListener(NAVIGATION_CHECK,protect);},[unsavedDetails]);
 const recoverOnly=!request;
 const activeId=reservation?.id??null;
 const pending=isPending(payment);
 const terminal=isTerminal(payment);
 const selected=hints?.slots.find(s=>s.id===slot);
 const eligible=hints?.slots.filter(s=>s.remaining>=(request?.potatoes.length??1))??[];
 const reservedSlot=hints?.slots.find(s=>s.id===reservation?.slotId);
 const checkoutStage=!reservation?1:pending?3:2;
 const showSteps=!!request&&!terminal;
 function update(field:keyof PickupDetails,value:string){setDetails(old=>({...old,[field]:value}));}
 async function operation(fn:()=>Promise<void>){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{await fn();}catch(e){setError(message(e));}finally{lock.current=false;setBusy(false);setLoaded(true);}
 }
 async function inspect(r:OwnedReservation){
  setReservation(r);
  const p=readCustomerPayment(await customerPost("payment",{action:"status",id:r.id}),r.id);
  setPayment(p);
  if(!isTerminal(p)){
   const saved=readDetails(await customerPost("pickup",{action:"read",id:r.id}));
   if(saved){setSavedDetails(saved);setDetails(saved);setHasDetails(true);}
  }
  requestAnimationFrame(()=>heading.current?.focus());
 }
 async function resume(){
  await operation(async()=>{
   const current=readOwnedReservation(await customerPost("checkout",{action:"current"}));
   if(current)await inspect(current);else setError("No order was found in this browser session.");
  });
 }
 async function reserve(){
  if(!request||!selected||selected.remaining<request.potatoes.length)return;
  await operation(async()=>{
   onReservationAttempt?.();
   await customerPost("checkout",{action:"start"});
   const current=readOwnedReservation(await customerPost("checkout",{action:"current"}));
   if(current&&current.state!=="released"){await inspect(current);return;}
   requestId.current??=crypto.randomUUID();setAttempted(true);
   const r=readOwnedReservation(await customerPost("checkout",{action:"reserve",command:{requestId:requestId.current,slotId:slot,quote:request}}));
   if(!r||r.id!==requestId.current||r.dropId!==request.dropId||r.slotId!==slot)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
   await inspect(r);
  });
 }
 async function pay(){
  if(!reservation||!payment||terminal)return;
  await operation(async()=>{
   if(payment.state==="reserved"){
    const saved=readDetails(await customerPost("pickup",{action:"save",id:reservation.id,details}));
    if(!saved)throw Error("PH_INVALID_PICKUP_DETAILS");
    setSavedDetails(saved);setDetails(saved);setHasDetails(true);
   }
   const next=readCustomerPayment(await customerPost("payment",{action:"checkout",id:reservation.id}),reservation.id);
   setPayment(next);
   if(next.url)window.location.assign(next.url);
  });
 }
 async function refresh(){
  if(!activeId)return;
  await operation(async()=>setPayment(readCustomerPayment(await customerPost("payment",{action:"status",id:activeId}),activeId)));
 }
 async function cancel(){
  if(!activeId||!payment||!["reserved","unstarted"].includes(payment.state))return;
  await operation(async()=>setPayment(readCustomerPayment(await customerPost("payment",{action:"cancel",id:activeId}),activeId)));
 }
 // Returning from Stripe never means paid. Retrieve the owned reservation, then poll only stored status.
 useEffect(()=>{
  if(!recoverOnly)return;
  const controller=new AbortController();
  let cancelled=false;
  async function load(){
   try{
    const current=readOwnedReservation(await customerPost("checkout",{action:"current"},controller.signal));
    if(cancelled)return;
    if(!current){setError("No order was found in this browser session.");return;}
    setReservation(current);
    const next=readCustomerPayment(await customerPost("payment",{action:"status",id:current.id},controller.signal),current.id);
    if(cancelled)return;
    setPayment(next);
    if(!isTerminal(next)){
     const saved=readDetails(await customerPost("pickup",{action:"read",id:current.id},controller.signal));
     if(!cancelled&&saved){setSavedDetails(saved);setDetails(saved);setHasDetails(true);}
    }
   }catch(e){if(!cancelled)setError(message(e));}
   finally{if(!cancelled)setLoaded(true);}
  }
  void load();
  return()=>{cancelled=true;controller.abort();};
 },[recoverOnly]);
 useEffect(()=>{
  if(!activeId||!pending||busy)return;
  if(pollBudget.current.id!==activeId)pollBudget.current={id:activeId,checks:0,lastStarted:0};
  const budget=pollBudget.current;
  const controller=new AbortController();let stopped=false,inFlight=false,settled=false,timer:ReturnType<typeof setTimeout>|undefined;
  function clear(){if(timer!==undefined){clearTimeout(timer);timer=undefined;}}
  function eligible(){return !stopped&&!settled&&!inFlight&&budget.checks<PAYMENT_STATUS_MAX_CHECKS&&document.visibilityState==="visible";}
  function schedule(delay:number){clear();if(eligible())timer=setTimeout(()=>{timer=undefined;void poll();},delay);}
  async function poll(){
   if(!eligible())return;
   inFlight=true;budget.lastStarted=Date.now();budget.checks++;
   try{
    const next=readCustomerPayment(await customerPost("payment",{action:"status",id:activeId},controller.signal),activeId!);
    if(stopped)return;
    setPayment(next);settled=!isPending(next);
   }catch{/* Preserve the last verified state; manual status refresh remains available. */}
   finally{inFlight=false;if(!stopped&&!settled)schedule(paymentStatusDelay(budget.checks));}
  }
  function wake(){
   if(document.visibilityState!=="visible"){clear();return;}
   if(!eligible())return;
   const wait=Math.max(0,paymentStatusDelay(budget.checks)-(Date.now()-budget.lastStarted));
   schedule(wait);
  }
  schedule(paymentStatusDelay(budget.checks));document.addEventListener("visibilitychange",wake);window.addEventListener("focus",wake);
  return()=>{stopped=true;controller.abort();clear();document.removeEventListener("visibilitychange",wake);window.removeEventListener("focus",wake);};
 },[activeId,pending,busy]);
 return <section className="ph-customer-checkout" aria-labelledby="customer-checkout-title">
  <div className="ph-menu-top"><div><p className="eyebrow">THE POTHEAD / CHECKOUT</p><h1 id="customer-checkout-title" ref={heading} tabIndex={-1}>{payment?.state==="paid"?"My order.":terminal?"Checkout closed.":reservation?"Pickup & payment.":recoverOnly?"Find my order.":"Choose pickup."}</h1></div>{request&&!reservation&&!error&&!attempted&&eligible.length>0&&<MascotPortrait characterId="buck-russet"/>}</div>
  <p className="ph-test-note">Sandbox checkout · use fictional contact details and a Stripe test card only. No real charge or food order.</p>
  {showSteps&&<nav className="ph-checkout-steps" aria-label="Checkout progress">{["Pickup time","Your details","Test payment"].map((label,i)=><span key={label} aria-current={checkoutStage===i+1?"step":undefined} data-complete={checkoutStage>i+1}><b aria-hidden="true">{checkoutStage>i+1?"✓":i+1}</b>{label}</span>)}</nav>}
  {error&&<p className="notice" role="alert">{error}</p>}
  {!reservation&&request&&<section className="ph-custom-section ph-pickup-selection">
   <div className="ph-checkout-stage-head"><div><p className="eyebrow">STEP 01 · CURBSIDE PICKUP</p><h2>Pickup time</h2><p>Choose a time that works for you.</p></div><div className="ph-pickup-bag-total"><small>{request.potatoes.length} {request.potatoes.length===1?"potato":"potatoes"}</small><strong>{dollars(localSubtotal??0)}</strong><small>Before tax</small></div></div>
   {!eligible.length?<p>No pickup times currently have enough room for your bag.</p>:<fieldset disabled={busy||attempted}><legend className="muted">Available times (Central time)</legend><div className="ph-checkout-slots">{eligible.map(s=><label key={s.id} className="ph-checkout-slot" data-selected={slot===s.id}><input type="radio" name="pickup-slot" checked={slot===s.id} onChange={()=>setSlot(s.id)}/><span className="ph-slot-copy"><strong>{pickupTime(s.startsAt)}</strong><small>Until {new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date(s.endsAt))}</small></span><span className="ph-slot-indicator" aria-hidden="true">{slot===s.id?"✓":"→"}</span></label>)}</div></fieldset>}
   <p className="ph-pickup-help" role="status">{selected?"Your selected time will be checked when you continue.":"Select a pickup time to continue."}</p>
   <button className="cta" disabled={!slot||busy} onClick={reserve}>{busy?"Checking availability…":attempted?"Recover reservation":"Continue to pickup details"}</button>
   {!attempted&&onBack&&<button className="ph-back" disabled={busy} onClick={onBack}>← Back to bag</button>}
   {attempted&&<Link href="/checkout" className="ph-back">Recover checkout</Link>}
  </section>}
  {!reservation&&recoverOnly&&<section className="ph-custom-section"><h2>Find your checkout</h2><p role="status">{loaded?"Check this browser for your most recent order.":"Finding your checkout…"}</p><button className="cta" disabled={busy||!loaded} onClick={resume}>Check my order</button>{loaded&&<div className="ph-actions ph-recovery-next"><Link className="ph-secondary" href="/checkout/receipt">Recover a saved receipt</Link><Link className="ph-secondary" href="/drops">Browse pickup drops</Link></div>}</section>}
  {reservation&&<div className={payment?.state==="paid"?"ph-paid-order-layout":"ph-menu-custom-grid"}><div>
   {payment?.state==="paid"?<CustomerTrackingPanel key={reservation.id} id={reservation.id} dropId={reservation.dropId}/>:terminal?<section className="ph-custom-section"><h2>Reservation released</h2><p>No further payment is needed for this checkout.</p>{request&&<Link className="cta" href={"/menu?customer=1&drop="+request.dropId}>Return to menu</Link>}</section>:!payment?<section className="ph-custom-section"><h2>Checking reservation</h2><button className="cta" disabled={busy} onClick={()=>void operation(()=>inspect(reservation))}>Recover checkout</button></section>:<>
   {pending?<section className="ph-custom-section ph-payment-pending"><p className="eyebrow">PAYMENT VERIFICATION</p><h2>Waiting for payment confirmation</h2><p role="status">Confirmation may take several minutes. We check the original checkout automatically for a limited time while this page is visible. If confirmation is delayed, check order status again; do not pay again or create a replacement order.</p><button className="cta" disabled={busy} onClick={refresh}>Check order status</button><button className="ph-back" disabled={busy} onClick={pay}>Resume original test checkout</button></section>:<form className="ph-custom-section ph-pickup-form" onSubmit={e=>{e.preventDefault();void pay();}}>
    <div className="ph-checkout-stage-head"><div><p className="eyebrow">STEP 02 · PICKUP DETAILS</p><h2>Pickup contact</h2><p>Tell us who will collect the order.</p></div></div>{reservedSlot&&<p className="ph-pickup-selected"><strong>Pickup:</strong> {pickupTime(reservedSlot.startsAt)}</p>}<fieldset disabled={busy||payment.state!=="reserved"}>
    <label>Pickup name<input required autoComplete="name" maxLength={80} value={details.name} onChange={e=>update("name",e.target.value)}/></label>
    <label>Phone number<input required type="tel" autoComplete="tel" maxLength={32} value={details.phone} onChange={e=>update("phone",e.target.value)}/></label>
    <div className="ph-vehicle-heading"><p className="eyebrow">CURBSIDE IDENTIFICATION</p><h2>What are you driving?</h2><p>These details help our team identify your vehicle.</p></div>
    <label>Vehicle color<input required maxLength={30} value={details.color} onChange={e=>update("color",e.target.value)}/></label>
    <div className="ph-pickup-grid"><label>Make<input required maxLength={40} value={details.make} onChange={e=>update("make",e.target.value)}/></label><label>Model<input required maxLength={50} value={details.model} onChange={e=>update("model",e.target.value)}/></label></div>
    </fieldset>
    {payment.state==="unstarted"&&<p>{hasDetails?"Saved pickup details are locked for this checkout.":"Pickup details are locked. Recover this checkout before paying."}</p>}
    <div className="ph-payment-handoff"><strong>Secure test payment</strong><p>Continue to Stripe to complete this sandbox checkout. Your payment is confirmed only after our system verifies it.</p></div>
    <button className="cta" type="submit" disabled={busy||payment.state==="unstarted"&&!hasDetails}>{busy?"Opening checkout…":"Continue to secure test payment"}</button>
    <button type="button" className="ph-back" disabled={busy} onClick={cancel}>Cancel reservation</button>
   </form>}
   </>}
   </div>{payment?.state!=="paid"&&<aside className="ph-builder-summary ph-checkout-summary" aria-label="Checkout total"><h2>Order summary</h2><dl><div><dt>Subtotal</dt><dd>{dollars(reservation.subtotalCents)}</dd></div><div><dt>Sandbox tax</dt><dd>$0.00</dd></div><div className="ph-builder-total"><dt>Test total</dt><dd>{dollars(reservation.subtotalCents)}</dd></div></dl>{reservation.dropId===request?.dropId&&localSubtotal!==undefined&&localSubtotal!==reservation.subtotalCents&&<p>Showing your existing reservation, not the current bag.</p>}<Link className="ph-back" href="/checkout">My checkout</Link></aside>}</div>}
 </section>;
}

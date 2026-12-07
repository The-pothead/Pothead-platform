"use client";
import {useState,useRef,useEffect,useCallback} from "react";
import {useRouter} from "next/navigation";
import {isTestCheckoutUrl} from "../../../lib/payment-contract";
import {emptyContact,contactFieldErrors,type ContactTextField,parseCheckoutContact,parsePickupVehicle,SMS_ORDER_CONSENT_TEXT,type CheckoutContact,type PickupVehicle} from "../../../lib/checkout-contact";
import OrderSummary from "./order-summary";
import OrderHistory from "./order-history";
import {paymentPresentation,availableBagLimit,reconcileBag} from "../../../lib/order-presentation";
import type {Receipt} from "../../../lib/checkout-confirmation";
type WaitlistEntry={drop:string;label:string;state:"waiting"|"withdrawn"|"expired"};
type Drop={id:string;label:string;remaining:number;items:{id:string;name:string;price_cents:number;remaining:number}[];slots:{id:string;starts_at:string;remaining:number}[]};
const storage="pothead-paid-guest-pass-v1";
const usd=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const date=(s:string)=>new Date(s).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})+" CT";
const canOrder=(d:Drop)=>availableBagLimit(d)>0;
function customerError(e:unknown){
 const code=e instanceof Error?e.message:"";
 if(code==="PH_INVALID_PASS")return "Your ordering session has changed or expired. Refresh this page to recover your current session before retrying.";
 if(["PH_CAPACITY_DROP","PH_CAPACITY_SLOT","PH_CAPACITY_ITEM","PH_STOCK_SHORTAGE","PH_ITEM_UNAVAILABLE","PH_STALE_PRICE","PH_DROP_CLOSED","PH_RESERVATION_WINDOW"].includes(code))return "Availability has changed. Refresh availability before trying again. No new order is confirmed by this message.";
 if(code==="PH_INVALID_CONTACT")return "Check the required contact and vehicle details.";
 if(code==="PH_SANDBOX_ACCOUNT_UNVERIFIED"||code==="PH_CHECKOUT_DISABLED")return "Checkout is temporarily unavailable. Please try again later.";
 return "We could not verify the request. Check your current order before retrying. Do not submit another payment.";
}
async function send(tag:string,action:string,extra:Record<string,unknown>={}){
 const r=await fetch("/api/guest/paid",{method:"POST",headers:{"Content-Type":"application/json","X-Pothead-Session":tag},body:JSON.stringify({action,...extra})});
 const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"Sandbox checkout unavailable");return b.result;
}
async function readPickupVehicle(tag:string,action:"status"|"update",revision:number|null=null,vehicle?:PickupVehicle){
 const r=await fetch("/api/guest/vehicle",{method:"POST",headers:{"Content-Type":"application/json","X-Pothead-Session":tag},body:JSON.stringify({action,...(action==="update"?{revision,vehicle:parsePickupVehicle(vehicle)}:{})})});
 const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"PH_PICKUP_UNAVAILABLE");
 if(!Number.isInteger(b.result?.revision))throw Error("PH_PICKUP_UNAVAILABLE");
 return {revision:b.result.revision as number,vehicle:parsePickupVehicle(b.result.vehicle)};
}
export default function PaidGuest({orderView=false,returned=false}:{orderView?:boolean;returned?:boolean}){
 const router=useRouter();
 const [loaded,setLoaded]=useState(false),[drops,setDrops]=useState<Drop[]>([]),[selected,setSelected]=useState(""),[slot,setSlot]=useState(""),[qty,setQty]=useState<Record<string,number>>({}),[reservation,setReservation]=useState(false),[receipt,setReceipt]=useState<Receipt|null>(null),[url,setUrl]=useState(""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[state,setState]=useState(""),[review,setReview]=useState(false);
 const [historyVersion,setHistoryVersion]=useState(0);
 const [receiptUpdated,setReceiptUpdated]=useState(""),[trackingError,setTrackingError]=useState(false);
 const [sessionError,setSessionError]=useState(""),[starting,setStarting]=useState(true),[step,setStep]=useState<"drop"|"bag"|"details">("drop");
 const [waitEntries,setWaitEntries]=useState<WaitlistEntry[]>([]),[waitEmail,setWaitEmail]=useState(""),[waitConsent,setWaitConsent]=useState(false),[waitNotice,setWaitNotice]=useState("");
 const [vehicle,setVehicle]=useState<PickupVehicle>({vehicleMake:"",vehicleModel:"",vehicleColor:""}),[vehicleRevision,setVehicleRevision]=useState<number|null>(null),[vehicleNotice,setVehicleNotice]=useState(""),[savedVehicle,setSavedVehicle]=useState<PickupVehicle|null>(null),[editingVehicle,setEditingVehicle]=useState(false);
 const [smsEnabled,setSmsEnabled]=useState<boolean|null>(null),[smsNotice,setSmsNotice]=useState("");
 const [contact,setContact]=useState<CheckoutContact>(emptyContact);
 const [touched,setTouched]=useState<Partial<Record<ContactTextField,boolean>>>({});
 const fieldErrors=contactFieldErrors(contact);
 const markTouched=(key:ContactTextField)=>setTouched(p=>({...p,[key]:true}));
 const missingFields=Object.keys(fieldErrors).length;
 const setField=(key:Exclude<keyof CheckoutContact,"emailMarketingOptIn"|"smsOrderOptIn">,value:string)=>setContact(p=>({...p,[key]:value}));
 let contactValid=false;try{parseCheckoutContact(contact);contactValid=true;}catch{/* show required fields */}
 const guard=useRef(false),trackingSequence=useRef(0),tag=useRef(""),stepHeading=useRef<HTMLHeadingElement>(null),drop=drops.find(d=>d.id===selected),total=Object.values(qty).reduce((a,b)=>a+b,0);
 const subtotal=drop?.items.reduce((n,i)=>n+(qty[i.id]??0)*i.price_cents,0)??0;
 const payment=paymentPresentation(state,review);
 const trackingId=receipt?.orderId??"";
 const trackingActive=!!receipt&&["confirmed","preparing","ready"].includes(receipt.status)&&!review&&!editingVehicle;
 const bagLimit=drop?availableBagLimit(drop):0;
 const showBag=loaded&&!reservation&&!orderView&&!!drop&&bagLimit>0&&step!=="drop";
 const pickupValid=!!slot&&total>0&&total<=(drop?.slots.find(s=>s.id===slot)?.remaining??0);
 const canPay=!!drop&&contactValid&&pickupValid&&total<=bagLimit;
 function goToStep(next:"drop"|"bag"|"details"){setStep(next);setMsg("");requestAnimationFrame(()=>stepHeading.current?.focus());}
 function chooseDrop(id:string){if(busy)return;if(id!==selected){if(total>0&&!window.confirm("Change drops? Your current bag will be cleared."))return;setSelected(id);setSlot("");setQty({});}goToStep("bag");}
 function continueDetails(){if(busy||!drop||!total||total>bagLimit)return;if(!pickupValid){document.getElementById("pickup-choice")?.focus();return;}if(!contactValid){const first=Object.keys(fieldErrors)[0] as ContactTextField|undefined;if(first){markTouched(first);document.getElementById("contact-"+first)?.focus();}return;}void checkout(false);}
 const work=useCallback(async(fn:()=>Promise<void>)=>{if(guard.current)return;guard.current=true;++trackingSequence.current;setBusy(true);try{await fn();}catch(e){setMsg(customerError(e));}finally{guard.current=false;setBusy(false);}},[]);
 const check=useCallback(async()=>{const r=await send(tag.current,"status");setReceipt(r?.receipt??null);setReceiptUpdated(r?.receipt?new Date().toISOString():"");setTrackingError(false);setState(r?.state??"");setReview(r?.review===true);setMsg("");if(r?.state!=="held"||r?.review)setUrl("");setVehicleRevision(null);setVehicleNotice("");setEditingVehicle(false);setSavedVehicle(null);
  if(r?.receipt&&["confirmed","preparing","ready"].includes(r.receipt.status)){
   try{const v=await readPickupVehicle(tag.current,"status");setSavedVehicle(v.vehicle);setVehicle(v.vehicle);setVehicleRevision(v.revision);}
   catch{/* receipt remains available even if vehicle lookup fails */}
  }
 },[]);
 const resetView=useCallback(()=>{setWaitEntries([]);setWaitEmail("");setWaitConsent(false);setWaitNotice("");setSmsEnabled(null);setSmsNotice("");setVehicleRevision(null);setVehicle({vehicleMake:"",vehicleModel:"",vehicleColor:""});setVehicleNotice("");setEditingVehicle(false);setSavedVehicle(null);setLoaded(false);setDrops([]);setReservation(false);setReceipt(null);setReceiptUpdated("");setTrackingError(false);setUrl("");setState("");setReview(false);setMsg("");setSelected("");setSlot("");setQty({});setContact(emptyContact);setTouched({});setStep("drop");},[]);
 const load=useCallback(async(action:"start"|"resume"|"new")=>work(async()=>{
  setSessionError("");setStarting(true);
  try{
   let legacy:string|null=null;try{legacy=sessionStorage.getItem(storage);}catch{/* optional legacy migration */}
   const r=await fetch("/api/guest/session",{method:"POST",headers:{"Content-Type":"application/json","X-Pothead-Session":tag.current},body:JSON.stringify({action,...(legacy&&/^[a-f0-9]{64}$/.test(legacy)?{legacy}:{})})});
   const b=await r.json();const nextTag=typeof b.sessionTag==="string"&&/^[a-f0-9]{64}$/.test(b.sessionTag)?b.sessionTag:"";
   if(!r.ok||!b.ok){if(action!=="new"||nextTag!==tag.current){resetView();tag.current=nextTag;}throw Error(b.code??"PH_GUEST_CHECKOUT_UNAVAILABLE");}
   if(!b.result){resetView();tag.current="";return;}
   if(typeof b.sessionTag!=="string"||!/^[a-f0-9]{64}$/.test(b.sessionTag))throw Error("PH_GUEST_CHECKOUT_UNAVAILABLE");tag.current=b.sessionTag;
   if(action==="new"){resetView();if(orderView){router.replace("/guest/checkout");return;}}
   try{sessionStorage.removeItem(storage);}catch{/* cookie recovery remains available */}
   setLoaded(true);setDrops(b.result.drops??[]);setReservation(!!b.result.reservationId);setUrl("");
   if(b.result.reservationId)await check();else{setSelected("");setSlot("");setQty({});setStep("drop");setMsg("");}
  }catch(e){const code=e instanceof Error?e.message:"";setSessionError(code);setMsg(code==="PH_EXISTING_ORDER"?"Your current order is still active. Check its status before starting another.":code==="PH_EXISTING_SESSION"?"Your current ordering session or waitlist is still active.":code==="PH_INVALID_PASS"?"This saved ordering session cannot be recovered. Contact the owner if you have an existing order.":code==="PH_PASS_LIMIT"?"Ordering is temporarily at its preview session limit. Please try again later.":"Unable to load ordering. Please try again.");}
  finally{setStarting(false);setHistoryVersion(v=>v+1);}
 }),[work,check,resetView,orderView,router]);
 useEffect(()=>{void Promise.resolve().then(()=>load(orderView?"resume":"start"));},[load,orderView]);
 // Use receipt history for read-only fulfillment updates. Never poll Stripe reconciliation.
 useEffect(()=>{
  if(!trackingActive||!trackingId)return;
  let controller:AbortController|null=null;
  const update=()=>{
   if(document.visibilityState!=="visible"||guard.current||controller)return;
   const request=new AbortController();controller=request;const seq=++trackingSequence.current;
   void (async()=>{
    try{
     const response=await fetch("/api/guest/history",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",cache:"no-store",signal:request.signal});
     const body=await response.json();
     if(!response.ok||!body.ok||!Array.isArray(body.receipts))throw Error("Receipt update unavailable");
     const current=body.receipts.find((r:Receipt)=>r.orderId===trackingId) as Receipt|undefined;
     if(!current||!["confirmed","preparing","ready","collected","cancelled"].includes(current.status))throw Error("Receipt update unavailable");
     if(request.signal.aborted||seq!==trackingSequence.current||guard.current)return;
     setReceipt(current);setReceiptUpdated(new Date().toISOString());setTrackingError(false);
    }catch{if(!request.signal.aborted&&seq===trackingSequence.current&&!guard.current)setTrackingError(true);}
    finally{if(controller===request)controller=null;}
   })();
  };
  const timer=window.setInterval(update,30000);
  document.addEventListener("visibilitychange",update);window.addEventListener("focus",update);
  return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",update);window.removeEventListener("focus",update);controller?.abort();};
 },[trackingActive,trackingId]);
 async function refreshAvailability(){await work(async()=>{const r=await send(tag.current,"catalog");if(r?.reservationId){setReservation(true);setContact(emptyContact);setReview(true);await check();return;}if(!Array.isArray(r?.drops))throw Error("PH_GUEST_CHECKOUT_UNAVAILABLE");const nextDrops=r.drops as Drop[];setDrops(nextDrops);const next=nextDrops.find(d=>d.id===selected);if(!drop||!next){setSelected("");setQty({});setSlot("");setStep("drop");setMsg(drop?"Your selected drop is no longer available. Choose another drop.":"Availability refreshed.");return;}const kept=reconcileBag(drop,next,qty,slot);setQty(kept.qty);setSlot(kept.slot);if(kept.changed||!canOrder(next)){setStep("bag");setMsg("Availability or pricing changed. Your bag has been updated; review it before continuing.");requestAnimationFrame(()=>stepHeading.current?.focus());}else setMsg("Availability refreshed. Your bag and pickup selection are unchanged.");});}
 async function waitlist(action:"status"|"join"|"withdraw",dropId?:string){await work(async()=>{
  const request=async(a:string,extra:Record<string,unknown>={})=>{const r=await fetch("/api/guest/waitlist",{method:"POST",headers:{"Content-Type":"application/json","X-Pothead-Session":tag.current},body:JSON.stringify({action:a,...extra})});const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"Waitlist unavailable");return b.result;};
  setWaitNotice("");
  try{
   if(action==="join"){await request("join",{drop:dropId,email:waitEmail,consent:waitConsent});setWaitEmail("");setWaitConsent(false);setWaitNotice("Request submitted. Check your saved entries below. No order or reservation has been made.");}
   if(action==="withdraw"){await request("withdraw",{drop:dropId});setWaitNotice("Waitlist entry withdrawn.");}
   const result=await request("status");setWaitEntries(result.entries??[]);
  }catch{setWaitNotice("Waitlist unavailable or request not verified. Refresh availability and try again.");}
 });}
 async function pickupVehicle(action:"status"|"update"){await work(async()=>{
  setVehicleNotice("");
  try{const v=await readPickupVehicle(tag.current,action,vehicleRevision,vehicle);
   setSavedVehicle(v.vehicle);setVehicle(v.vehicle);setVehicleRevision(v.revision);setEditingVehicle(action==="status");setVehicleNotice(action==="update"?"Pickup vehicle updated. Your order and payment are unchanged.":"");
  }catch(e){if(e instanceof Error&&e.message==="PH_VEHICLE_CONFLICT"){setVehicleRevision(null);setSavedVehicle(null);setEditingVehicle(false);setVehicleNotice("Vehicle changed in another session. Reload current details before saving.");}else setVehicleNotice("Vehicle details unavailable or invalid. Refresh the receipt and try again.");}
 });}
 async function smsPreference(action:"status"|"withdraw"){await work(async()=>{
 setSmsNotice("");
 try{const r=await fetch("/api/guest/sms",{method:"POST",headers:{"Content-Type":"application/json","X-Pothead-Session":tag.current},body:JSON.stringify({action})});const b=await r.json();if(!r.ok||!b.ok||typeof b.result?.enabled!=="boolean")throw Error("SMS preferences unavailable.");setSmsEnabled(b.result.enabled);setSmsNotice(action==="withdraw"?"Order text notifications disabled. Email and order status are unchanged.":"");}
 catch{setSmsNotice("SMS preferences could not be verified. Please try again.");}
 });}
 async function checkout(resume:boolean){await work(async()=>{
  setUrl("");
  try{const r=await send(tag.current,resume?"resume":"reserve",resume?{}:{contact:parseCheckoutContact(contact),drop:drop!.id,slot,lines:drop!.items.filter(i=>qty[i.id]>0).map(i=>({menu_id:i.id,quantity:qty[i.id],quoted_price_cents:i.price_cents}))});setReservation(true);setContact(emptyContact);setState(r.state);if(r.url){if(r.state!=="held"||!isTestCheckoutUrl(r.url))throw Error("Unexpected Stripe URL");setReview(false);setUrl(r.url);setMsg("");window.location.assign(r.url);}else await check();}
  catch(e){setUrl("");try{const r=await send(tag.current,"catalog");setReservation(!!r.reservationId);if(r.reservationId){setContact(emptyContact);setReview(true);await check();}}catch{/* Do not show a resumable payment until verified. */setReservation(true);setReview(true);}throw e;}
 });}
 const pickupDetails=receipt&&["confirmed","preparing","ready"].includes(receipt.status)&&<div className="checkout"><h3>Pickup vehicle</h3>{savedVehicle?<p className="ph-vehicle-display">{savedVehicle.vehicleColor} {savedVehicle.vehicleMake} {savedVehicle.vehicleModel}</p>:<p className="muted">Saved vehicle details are not available yet.</p>}<p>Arriving in a different vehicle?</p>{!editingVehicle&&<button disabled={busy} onClick={()=>pickupVehicle("status")}>{savedVehicle?"Change vehicle":"View / edit pickup vehicle"}</button>}{editingVehicle&&vehicleRevision!==null&&<>{([["vehicleMake","Make",60],["vehicleModel","Model",60],["vehicleColor","Color",40]] as const).map(([k,label,max])=><label key={k}>{label}<input maxLength={max} value={vehicle[k]} disabled={busy} onChange={e=>setVehicle(p=>({...p,[k]:e.target.value}))}/></label>)}<button disabled={busy||Object.values(vehicle).some(v=>!v.trim())} onClick={()=>pickupVehicle("update")}>Save pickup vehicle</button><button disabled={busy} onClick={()=>{if(savedVehicle)setVehicle(savedVehicle);setEditingVehicle(false);setVehicleNotice("");}}>Cancel edit</button></>}<p role="status">{vehicleNotice}</p></div>;
 return <div className={"ph-order-layout"+(showBag?" ph-order-has-bag":"")}><section className="checkout ph-order-main" aria-label={reservation||orderView?"Your order":"Order pickup"} aria-busy={starting||busy}>
 {starting&&<div className="ph-loading" role="status"><strong>{orderView?"Finding your order…":"Checking available drops…"}</strong><div className="ph-skeleton" aria-hidden="true"><span/><span/><span/></div></div>}
 {!starting&&!loaded&&<><p>{orderView&&!sessionError?(returned?"We could not find the saved checkout on this browser. If you submitted payment, contact the owner before ordering again.":"No saved order was found on this browser."):"Ordering is not available right now."}</p><button className="cta" disabled={busy} onClick={()=>load(orderView?"resume":"start")}>{orderView?"Check again":"Try again"}</button>{sessionError==="PH_INVALID_PASS"&&!returned&&<button disabled={busy} onClick={()=>load("new")}>Start a new order if eligible</button>}{orderView&&!returned&&<a className="ph-secondary" href="/guest/checkout">Start an order</a>}</>}
 {!starting&&loaded&&!reservation&&orderView&&<div className="notice">{returned?"No matching saved reservation was found. If you submitted payment, contact the owner before placing another order.":<>No order has been placed in this session. <a href="/guest/checkout">Continue ordering</a>.</>}</div>}
 {!starting&&loaded&&!reservation&&!orderView&&<><nav className="ph-order-steps" aria-label="Order progress">{([["drop","1. Drop"],["bag","2. Potatoes"],["details","3. Pickup & checkout"]] as const).map(([id,label])=><button key={id} disabled={busy||(id!=="drop"&&!drop)||(id==="details"&&(!total||total>bagLimit))} aria-current={step===id?"step":undefined} onClick={()=>goToStep(id)}>{label}</button>)}</nav>{step==="drop"&&<><h3 ref={stepHeading} tabIndex={-1}>Choose your drop</h3><p className="muted">Limited batches. Choose a release to see its available potatoes and pickup times.</p>{drops.length===0?<div className="ph-empty-state"><h4>No open drops</h4><p>Check back when the next release opens.</p><button disabled={busy} onClick={()=>load("start")}>Refresh availability</button></div>:<div className="ph-drop-options" aria-label="Available releases">{drops.map(d=><button type="button" key={d.id} className="ph-drop-choice ph-drop-direct" data-selected={selected===d.id} disabled={busy} onClick={()=>chooseDrop(d.id)}><span className="ph-drop-copy"><strong>{d.label}</strong><small>{d.slots.length?"Pickup from "+date(d.slots[0].starts_at):"No available pickup intervals"}</small><span className="ph-drop-state" data-open={canOrder(d)}>{canOrder(d)?d.remaining+" potatoes remaining":"Currently unavailable"}</span></span><span className="ph-drop-next">{canOrder(d)?"Choose →":"Waitlist →"}</span></button>)}</div>}</>}{msg&&(step==="bag"||step==="drop")&&<p className="ph-feedback" role="status">{msg}</p>}{step==="bag"&&drop&&!canOrder(drop)&&<div className="checkout"><h3 ref={stepHeading} tabIndex={-1}>Join the drop waitlist</h3><button className="ph-back" disabled={busy} onClick={()=>goToStep("drop")}>← Change drop</button><p>This drop has no available capacity. Register interest only. No payment, reservation or priority is promised. Preview only: use an address ending in @example.invalid or delivered@resend.dev; only the Resend simulator can receive a test alert.</p><label>Test email<input type="email" maxLength={254} value={waitEmail} disabled={busy} onChange={e=>setWaitEmail(e.target.value)}/></label><label><input type="checkbox" style={{width:"auto",minHeight:0}} checked={waitConsent} disabled={busy} onChange={e=>setWaitConsent(e.target.checked)}/> I agree to one drop-specific availability email if a spot opens. Not promotional email or SMS consent.</label><button disabled={busy||!waitConsent||!waitEmail.trim()} onClick={()=>waitlist("join",drop.id)}>Join waitlist</button></div>}{step==="bag"&&drop&&canOrder(drop)&&<><h3 ref={stepHeading} tabIndex={-1}>Choose your potatoes</h3><button className="ph-back" disabled={busy} onClick={()=>goToStep("drop")}>← Change drop</button><p className="ph-selection-context">{drop.label} · {total}/{bagLimit} potatoes</p><div className="ph-potato-list">{drop.items.map(i=><article className="item ph-potato-row" data-in-bag={(qty[i.id]??0)>0} key={i.id}><div><h3>{i.name}</h3><p>{usd(i.price_cents)}{i.remaining<=0?" · Sold out":""}</p></div><div className="stepper"><button aria-label={"Remove "+i.name} disabled={busy||!qty[i.id]} onClick={()=>setQty(p=>({...p,[i.id]:Math.max(0,(p[i.id]??0)-1)}))}>−</button><span aria-live="polite">{qty[i.id]??0}</span><button aria-label={"Add "+i.name} disabled={busy||total>=bagLimit||(qty[i.id]??0)>=i.remaining} onClick={()=>{setQty(p=>({...p,[i.id]:(p[i.id]??0)+1}));if((drop.slots.find(s=>s.id===slot)?.remaining??0)<total+1)setSlot("");}}>+</button></div></article>)}</div><button className="cta ph-inline-checkout" disabled={busy||!total||total>bagLimit} onClick={()=>goToStep("details")}>Continue to pickup</button></>}{step==="details"&&drop&&<><div id="pickup-details" className="ph-pickup-section"><h3 ref={stepHeading} tabIndex={-1}>Schedule pickup</h3><button className="ph-back" disabled={busy} onClick={()=>goToStep("bag")}>← Edit potatoes</button><div className="ph-review-lines">{drop.items.filter(i=>(qty[i.id]??0)>0).map(i=><p key={i.id}><span>{qty[i.id]} × {i.name}</span><strong>{usd(qty[i.id]*i.price_cents)}</strong></p>)}</div><label>Pickup interval<select id="pickup-choice" disabled={busy} value={slot} onChange={e=>setSlot(e.target.value)}><option value="">Choose a pickup time</option>{drop.slots.map(s=><option key={s.id} value={s.id} disabled={s.remaining<total}>{date(s.starts_at)}{s.remaining<total?" · Not enough availability":""}</option>)}</select></label><p className="ph-subtotal">Bag subtotal: <strong>{usd(subtotal)}</strong></p></div><div className="checkout ph-contact-form"><h3>Contact information</h3><p>Use fictional contact details for sandbox testing. We use your details to communicate about your order and coordinate pickup.</p><div className="ph-contact-grid">{([["firstName","First name","text","given-name",80,true],["lastName","Last name (optional)","text","family-name",80,false],["email","Email","email","email",254,true],["phone","Phone number","tel","tel",32,true]] as const).map(([key,label,type,autocomplete,max,required])=><label key={key} className={key==="email"||key==="phone"?"ph-contact-wide":undefined}>{label}<input id={"contact-"+key} required={required} type={type} autoComplete={autocomplete} maxLength={max} disabled={busy} value={contact[key]} onBlur={()=>markTouched(key)} onChange={e=>setField(key,e.target.value)} aria-invalid={!!(touched[key]&&fieldErrors[key])} aria-describedby={touched[key]&&fieldErrors[key]?"contact-error-"+key:undefined}/>{touched[key]&&fieldErrors[key]&&<span className="ph-field-error" id={"contact-error-"+key}>{fieldErrors[key]}</span>}</label>)}</div><h3>Pickup vehicle</h3><p>Enter the vehicle you expect to arrive in so we can identify your order at pickup.</p><div className="ph-contact-grid">{([["vehicleMake","Make (e.g. Ford)",60],["vehicleModel","Model (e.g. F-150)",60],["vehicleColor","Color (e.g. white)",40]] as const).map(([key,label,max])=><label key={key}>{label}<input id={"contact-"+key} required maxLength={max} disabled={busy} value={contact[key]} onBlur={()=>markTouched(key)} onChange={e=>setField(key,e.target.value)} aria-invalid={!!(touched[key]&&fieldErrors[key])} aria-describedby={touched[key]&&fieldErrors[key]?"contact-error-"+key:undefined}/>{touched[key]&&fieldErrors[key]&&<span className="ph-field-error" id={"contact-error-"+key}>{fieldErrors[key]}</span>}</label>)}</div><fieldset className="ph-consent-fields"><legend>Optional updates</legend><label><input type="checkbox" disabled={busy} checked={contact.emailMarketingOptIn} onChange={e=>setContact(p=>({...p,emailMarketingOptIn:e.target.checked}))}/> <span>Yes, I would like optional promotional emails from The Pothead. Not required to order.</span></label><label><input type="checkbox" disabled={busy} checked={contact.smsOrderOptIn} onChange={e=>setContact(p=>({...p,smsOrderOptIn:e.target.checked}))}/><span>{SMS_ORDER_CONSENT_TEXT}</span></label></fieldset><p className="muted" role="status">{missingFields?missingFields+" contact or vehicle "+(missingFields===1?"field needs":"fields need")+" attention.":!slot?"Choose your pickup interval to continue.":"Contact and vehicle details complete."}</p></div>{msg&&<p className="ph-feedback" role="status">{msg}</p>}<button className="cta ph-inline-checkout" disabled={busy||!canPay} onClick={()=>checkout(false)}>Continue to secure checkout</button></>}</>}
 {receipt&&<OrderSummary receipt={receipt} busy={busy} refresh={()=>void work(check)} trackingActive={trackingActive} updated={receiptUpdated} trackingError={trackingError} pickupDetails={pickupDetails}/>}{receipt&&review&&<p className="notice" role="alert">{payment.message}</p>}
 {reservation&&!receipt&&<section className="ph-status-panel" aria-label="Payment status"><p className="eyebrow">PAYMENT STATUS</p><h2>{payment.title}</h2><p>{payment.message}</p>{url&&state==="held"&&!review&&<><p role="status">Opening secure checkout. If it does not open automatically, use the link below.</p><a className="ph-primary ph-payment-link" href={url} rel="noreferrer">Open secure checkout</a></>}{!url&&payment.resume&&<button className="cta" disabled={busy} onClick={()=>checkout(true)}>Resume checkout</button>}<button className="ph-status-refresh" disabled={busy} onClick={()=>void work(check)}>Refresh status</button></section>}
 {loaded&&<details className="ph-order-extra"><summary>Waitlist entries</summary><div className="checkout"><button disabled={busy} onClick={()=>waitlist("status")}>Check saved waitlist entries</button>{waitEntries.map(w=><div key={w.drop}><p>{w.label} · {w.state}</p>{w.state==="waiting"&&<button disabled={busy} onClick={()=>waitlist("withdraw",w.drop)}>Leave waitlist</button>}</div>)}<p role="status">{waitNotice}</p></div></details>}{reservation&&<><details className="ph-order-extra"><summary>Order notification preferences</summary><div className="checkout"><p>{smsEnabled===null?"Check this order's text preferences.":smsEnabled?"Order texts opted in (preview only).":"Order texts disabled."}</p><button disabled={busy} onClick={()=>smsPreference("status")}>Check text preferences</button><button disabled={busy||smsEnabled===false} onClick={()=>smsPreference("withdraw")}>Stop order texts</button><p role="status">{smsNotice}</p></div></details></>}


 {msg&&(!loaded||reservation||orderView)&&<p className="ph-feedback" role="status">{msg}</p>}{!starting&&loaded&&!reservation&&!orderView&&drops.length>0&&<button className="ph-back" disabled={busy} onClick={()=>void refreshAvailability()}>Refresh availability</button>}{loaded&&reservation&&!review&&(state==="released"||receipt?.status==="collected"||receipt?.status==="cancelled")&&<button className="cta" disabled={busy} onClick={()=>{if(window.confirm("Start another order? Save a copy of your receipt. Recent orders may be available on this browser."))void load("new");}}>Start another order</button>}
 {orderView&&!starting&&<OrderHistory key={historyVersion} currentOrder={receipt?.orderId}/>}
 </section>{showBag&&drop&&<aside className="ph-bag" aria-label="Current bag summary"><div className="ph-bag-heading"><div><p className="eyebrow">YOUR BAG</p><h2>{total} {total===1?"potato":"potatoes"}</h2></div><strong className="ph-bag-total" aria-live="polite">{usd(subtotal)}</strong></div><div className="ph-bag-detail"><p className="muted">{drop.label}</p>{total===0?<p>Choose your potatoes to get started.</p>:<ul>{drop.items.filter(i=>(qty[i.id]??0)>0).map(i=><li key={i.id}><span>{qty[i.id]} × {i.name}</span><strong>{usd(qty[i.id]*i.price_cents)}</strong></li>)}</ul>}<p className="muted">{drop.slots.some(s=>s.id===slot)?date(drop.slots.find(s=>s.id===slot)!.starts_at):"Pickup time not selected"} · {total}/{bagLimit} potatoes</p><p className="muted">Subtotal only. Nothing reserved or charged yet.</p></div><button className="cta ph-bag-next" disabled={busy||!total||total>bagLimit} onClick={()=>step==="details"?continueDetails():goToStep("details")}>{step==="details"?(canPay?"Continue to payment":!pickupValid?"Choose pickup time":"Complete details"):"Continue to pickup"}</button></aside>}</div>;
}

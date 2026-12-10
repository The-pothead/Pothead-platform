"use client";
import {useRef,useState} from "react";
import type {MenuV2QuoteRequest} from "../../lib/menu-v2-quote-request";
import {dollars} from "../../lib/menu-v2";
import PaymentRehearsal from "./payment-rehearsal-v2";
type Slot={id:string;startsAt:string;endsAt:string;remaining:number};
type Row={id:string;revision:number;subtotalCents:number;createdAt:string;pickupAt:string;state:"held";paymentState?:"reserved"|"unstarted"|"payment_pending"};
type Status={id:string;state:"held"|"released"|"cancelled"|"not_found";revision?:number;subtotalCents?:number;paymentState?:string};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const time=(s:string)=>new Date(s).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
const storageKey=(drop:string)=>"pothead-v2-rehearsal:"+drop;
const errorText:Record<string,string>={PH_V2_REHEARSAL_DISABLED:"New reservation rehearsals are disabled.",PH_STOCK_PLAN_REQUIRED:"Lock a prepared stock allocation first.",PH_STOCK_SHORTAGE:"Not enough stock or pickup capacity.",PH_MENU_V2_CONFLICT:"Menu revision changed. Reload the saved preview.",PH_STALE_MENU_V2:"Menu revision changed. Reload the saved preview.",PH_DRAFT_ONLY:"This drop is not a draft.",PH_PAYMENT_REVIEW:"Payment verification is required before releasing stock.",PH_IDEMPOTENCY_CONFLICT:"Reservation ID conflicts with another request. Check its status."};
export default function ReservationRecovery({drop,request,subtotal}:{drop:string;request?:MenuV2QuoteRequest;subtotal?:number}){
 const [rows,setRows]=useState<Row[]|null>(null),[slots,setSlots]=useState<Slot[]|null>(null),[slot,setSlot]=useState(""),[lookup,setLookup]=useState(""),[pending,setPending]=useState(""),[status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[ready,setReady]=useState(false);
 const guard=useRef(false);
 const [paymentId,setPaymentId]=useState("");
 async function send(action:string,extra:Record<string,unknown>={}){
  const r=await fetch("/api/owner/menu-v2/rehearsal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,drop,...extra}),cache:"no-store",signal:AbortSignal.timeout(20000)});
  const b=await r.json();if(!r.ok||b.ok!==true||b.previewOnly!==true)throw Error(r.status===403?"PH_OWNER_REQUIRED":b.code??"PH_V2_REHEARSAL_UNCERTAIN");return b.result;
 }
 async function work(fn:()=>Promise<void>){if(guard.current)return;guard.current=true;setBusy(true);setNotice("");try{await fn();}catch(e){const code=e instanceof Error?e.message:"";setNotice(code==="PH_OWNER_REQUIRED"?"Owner session expired. Sign in again.":errorText[code]??"Outcome not verified. Check or cancel the same reservation ID before starting another.");}finally{guard.current=false;setBusy(false);}}
 async function list(){const r=await send("list");if(!Array.isArray(r?.active)||r.active.length>101||r.active.some((x:Row)=>!uuid.test(x.id)||x.state!=="held"))throw Error("PH_V2_REHEARSAL_UNCERTAIN");setRows(r.active);}
 async function readStatus(id:string,action:"status"|"release"){
  const s:Status=await send(action,{id});if(s?.id!==id||!["held","released","cancelled","not_found"].includes(s.state))throw Error("PH_V2_REHEARSAL_UNCERTAIN");
  setStatus(s);setLookup(id);
  if(s.state==="released"||s.state==="cancelled"||s.paymentState==="paid"){try{if(localStorage.getItem(storageKey(drop))===id)localStorage.removeItem(storageKey(drop));}catch{/* server state is authoritative */}setPending(p=>p===id?"":p);}
  return s;
 }
 function load(){void work(async()=>{setReady(false);setSlots(null);let stored="";try{stored=localStorage.getItem(storageKey(drop))??"";}catch{setNotice("Browser storage unavailable. Recovery list remains usable.");}if(uuid.test(stored)){setPending(stored);setLookup(stored);const recovered=await readStatus(stored,"status");if(request&&recovered.state==="held"&&recovered.paymentState!=="paid")setPaymentId(stored);}else setPending("");await list();setReady(true);});}
 function loadSlots(){if(!request)return;void work(async()=>{const r=await send("slots");if(String(r?.revision)!==request.version.split(":")[1]||!Array.isArray(r?.slots))throw Error("PH_STALE_MENU_V2");setSlots(r.slots);setSlot("");});}
 function reserve(){if(!ready||!request||!slots||pending||!slots.some(s=>s.id===slot&&s.remaining>=request.potatoes.length))return;
  if(!window.confirm("Reserve draft stock for this rehearsal? No payment or actual order will be created."))return;
  void work(async()=>{const old=localStorage.getItem(storageKey(drop));if(old){setPending(old);setLookup(old);throw Error("PH_V2_REHEARSAL_UNCERTAIN");}const id=crypto.randomUUID();localStorage.setItem(storageKey(drop),id);if(localStorage.getItem(storageKey(drop))!==id)throw Error("PH_V2_REHEARSAL_UNCERTAIN");setPending(id);setLookup(id);setStatus(null);
   const r:Status=await send("reserve",{id,slot,request});if(r?.id!==id||r.state!=="held"||r.subtotalCents!==subtotal)throw Error("PH_V2_REHEARSAL_UNCERTAIN");setStatus(r);setNotice("Stock reserved. Continue to the test payment below, or release the reservation if you cancel.");setSlots(null);setPaymentId(id);await list();
  });
 }
 function check(id:string){if(!uuid.test(id))return;void work(async()=>{await readStatus(id,"status");await list();});}
 function release(id:string){if(!uuid.test(id)||!window.confirm("Release or cancel this rehearsal reservation?"))return;void work(async()=>{const r=await readStatus(id,"release");if(r.state!=="released"&&r.state!=="cancelled")throw Error("PH_V2_REHEARSAL_UNCERTAIN");setNotice("Reservation closed. Any held stock has been released.");setPaymentId(current=>current===id?"":current);setSlots(null);await list();});}
 return <section className="ph-v2-drop-group"><h4>Reservation rehearsals</h4><small className="muted">Owner sandbox only · no real orders or charges</small>
 <div><button type="button" disabled={busy} onClick={load}>{ready?"Refresh reservations":"Load reservations"}</button></div>
 {notice&&<p role="status">{notice}</p>}
 {rows&&<><p>{rows.length>100?"100+ active rehearsals · release entries and refresh":rows.length+" active rehearsals"}</p>{rows.slice(0,100).map(r=><article key={r.id}><strong>{dollars(r.subtotalCents)} · snapshot {r.revision}</strong><p>Pickup {time(r.pickupAt)} CT · {r.paymentState==="payment_pending"?"payment verification required":r.paymentState==="unstarted"?"quote frozen":"held"}</p><small>{r.id}</small><div><button type="button" disabled={busy} onClick={()=>setPaymentId(r.id)}>Manage test payment</button>{r.paymentState!=="payment_pending"&&<button type="button" disabled={busy} onClick={()=>release(r.id)}>Release rehearsal</button>}</div></article>)}</>}
 <details open={pending?true:undefined}><summary>Recover by reservation ID</summary><label>Reservation ID<input value={lookup} disabled={busy} onChange={e=>{setLookup(e.target.value);setStatus(null);}}/></label><button type="button" disabled={busy||!uuid.test(lookup)} onClick={()=>check(lookup)}>Check status</button><button type="button" disabled={busy||!uuid.test(lookup)} onClick={()=>setPaymentId(lookup)}>Manage test payment</button>{status?.paymentState!=="paid"&&status?.paymentState!=="payment_pending"&&<button type="button" disabled={busy||!uuid.test(lookup)} onClick={()=>release(lookup)}>Cancel or release</button>}{status&&<p role="status">Reservation {status.paymentState==="paid"?"test payment confirmed · stock consumed":status.paymentState==="payment_pending"?"payment verification required":status.state==="not_found"?"not found yet — cancel to prevent a late hold":status.state}{status.subtotalCents!==undefined?" · "+dollars(status.subtotalCents):""}</p>}{pending&&<p role="alert">Pending ID: {pending}. Resolve this rehearsal before starting another.</p>}</details>
 {paymentId&&<PaymentRehearsal key={drop+":"+paymentId} drop={drop} id={paymentId} onTerminal={()=>{void work(async()=>{await readStatus(paymentId,"status");await list();});}}/>}
 {request&&ready&&<><button type="button" disabled={busy||!!pending} onClick={loadSlots}>Load pickup slots</button>{slots&&<><label>Rehearsal pickup<select value={slot} disabled={busy||!!pending} onChange={e=>setSlot(e.target.value)}><option value="">Choose pickup</option>{slots.map(s=><option key={s.id} value={s.id} disabled={s.remaining<request.potatoes.length}>{time(s.startsAt)} CT · {s.remaining} remaining</option>)}</select></label><button type="button" className="cta" disabled={busy||!!pending||!slots.some(s=>s.id===slot&&s.remaining>=request.potatoes.length)} onClick={reserve}>Reserve rehearsal stock</button></>}</>}
 </section>;
}

"use client";
import {useRef,useState} from "react";
import type {CheckoutInput} from "../../lib/owner-checkout";
type Drop={id:string;label:string;status:string;remaining:number;items:{id:string;name:string;price_cents:number;remaining:number}[];slots:{id:string;starts_at:string;remaining:number}[]};
const storageKey="pothead-owner-test-checkout-v1";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
export default function CheckoutManager({drops,refresh}:{drops:Drop[];refresh:()=>Promise<void>}){
 const [dropId,setDropId]=useState(""),[slot,setSlot]=useState(""),[qty,setQty]=useState<Record<string,number>>({}),[pending,setPending]=useState<CheckoutInput|null>(null),[url,setUrl]=useState(""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 const guard=useRef(false),drop=drops.find(d=>d.id===dropId),total=Object.values(qty).reduce((a,b)=>a+b,0);
 const locked=busy||!!pending;
 async function submit(){
  if(guard.current||(!pending&&(!drop||!slot||total<1||total>4)))return;
  guard.current=true;setBusy(true);setUrl("");
  try{
   let request=pending;
   if(!request){
    // Do not replace an unresolved checkout after reload.
    const saved=sessionStorage.getItem(storageKey);
    if(saved){setPending(JSON.parse(saved));setMsg("A previous checkout is saved. Resume it or verify it in Payments before starting another.");return;}
    request={drop:drop!.id,slot,key:crypto.randomUUID(),lines:drop!.items.filter(i=>qty[i.id]>0).map(i=>({menu_id:i.id,quantity:qty[i.id],quoted_price_cents:i.price_cents}))};
    sessionStorage.setItem(storageKey,JSON.stringify(request));setPending(request);
   }
   const res=await fetch("/api/owner/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request)}),b=await res.json();
   if(!res.ok||!b.ok)throw Error(b.code==="PH_CHECKOUT_DISABLED"?"Sandbox checkout is disabled. No payment was started by this response.":b.code==="PH_CHECKOUT_REVIEW"&&b.diagnostic?"Checkout needs review ("+b.diagnostic.stage+" / "+b.diagnostic.reason+(b.diagnostic.stripeCode?" / "+b.diagnostic.stripeCode:"")+(b.diagnostic.parameter&&b.diagnostic.parameter!=="unknown"?" / "+b.diagnostic.parameter:"")+"). Keep the saved request.":b.code??"Checkout uncertain; retain the same request.");
   if(b.result.reservationId!==request.key)throw Error("Checkout response did not match saved request.");
   if(b.result.url){const u=new URL(b.result.url);if(u.origin!=="https://checkout.stripe.com"||!u.pathname.startsWith("/c/pay/"))throw Error("Unexpected checkout URL.");setUrl(u.href);setMsg("Test checkout is reserved. Open Stripe to complete a sandbox payment. Return here to check payment status.");}
   else setMsg("Reservation status: "+b.result.state+". Check Payments for the verified outcome.");
   try{await refresh();}catch{/* saved request retained */}
  }catch(e){setMsg(e instanceof Error?e.message:"Checkout unavailable; retain the same request.");}finally{guard.current=false;setBusy(false);}
 }
 function restore(){try{const saved=sessionStorage.getItem(storageKey);if(!saved){setMsg("No saved request in this browser tab.");return;}setPending(JSON.parse(saved));setUrl("");setMsg("Saved request restored. Resume the same checkout.");}catch{setMsg("Saved request unavailable.");}}
 function clear(){if(!window.confirm("Only clear after verifying the old reservation in Payments. This does not cancel or release it. Start a separate checkout?"))return;try{sessionStorage.removeItem(storageKey);setPending(null);setUrl("");setMsg("Saved request cleared; existing reservation is unchanged.");}catch{setMsg("Could not clear saved request.");}}
 return <section className="owner-card"><h2>Sandbox checkout</h2><p className="muted">Owner-only test flow. Requires enabled sandbox, stock enforcement and a published drop with at least 35 minutes remaining before sales close and pickup. Never enter real card details.</p>
 <label>Drop<select disabled={locked} value={dropId} onChange={e=>{setDropId(e.target.value);setSlot("");setQty({});}}><option value="">Choose a published drop</option>{drops.filter(d=>d.status==="published").map(d=><option key={d.id} value={d.id}>{d.label} · {d.remaining} remaining</option>)}</select></label>
 {drop&&<><div className="menu">{drop.items.map(i=><article className="item" key={i.id}><h3>{i.name}</h3><p>{money(i.price_cents)}</p><div className="stepper"><button disabled={locked||!qty[i.id]} aria-label={"Remove "+i.name} onClick={()=>setQty(p=>({...p,[i.id]:Math.max(0,(p[i.id]??0)-1)}))}>−</button><span>{qty[i.id]??0}</span><button disabled={locked||total>=4||(qty[i.id]??0)>=i.remaining||total>=drop.remaining} aria-label={"Add "+i.name} onClick={()=>setQty(p=>({...p,[i.id]:(p[i.id]??0)+1}))}>+</button></div></article>)}</div><label>Pickup interval<select disabled={locked} value={slot} onChange={e=>setSlot(e.target.value)}><option value="">Choose a pickup interval</option>{drop.slots.map(s=><option key={s.id} value={s.id}>{new Date(s.starts_at).toLocaleString("en-US",{timeZone:"America/Chicago"})} CT · {s.remaining} remaining</option>)}</select></label><p>{total}/4 potatoes · {money(drop.items.reduce((n,i)=>n+(qty[i.id]??0)*i.price_cents,0))} fictional subtotal</p></>}
 {pending&&<p className="owner-order-id">Saved reservation key: {pending.key}</p>}
 <button className="cta" disabled={busy||(!pending&&(!drop||!slot||!total))} onClick={submit}>{pending?"Resume exact sandbox checkout":"Reserve and open test checkout"}</button>
 {!pending&&<button className="owner-secondary" disabled={busy} onClick={restore}>Restore saved checkout</button>}{pending&&<button className="owner-secondary" disabled={busy} onClick={clear}>Clear saved request</button>}
 {url&&<a className="owner-secondary owner-link" href={url} target="_blank" rel="noopener noreferrer">Open Stripe sandbox checkout</a>}<p role="status">{msg}</p>
 <p className="muted">The return page does not confirm payment. Verify the reservation or order in Payments. Session storage is limited to this browser tab; the database remains authoritative.</p></section>;
}

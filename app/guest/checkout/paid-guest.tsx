"use client";
import {useState,useRef,useEffect,useCallback} from "react";
import {isTestCheckoutUrl} from "../../../lib/payment-contract";
import type {Receipt} from "../../../lib/checkout-confirmation";
type Drop={id:string;label:string;remaining:number;items:{id:string;name:string;price_cents:number;remaining:number}[];slots:{id:string;starts_at:string;remaining:number}[]};
const storage="pothead-paid-guest-pass-v1";
const usd=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const date=(s:string)=>new Date(s).toLocaleString("en-US",{timeZone:"America/Chicago"})+" CT";
async function send(code:string,action:string,extra:Record<string,unknown>={}){
 const r=await fetch("/api/guest/paid",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,action,...extra})});
 const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"Sandbox checkout unavailable");return b.result;
}
export default function PaidGuest(){
 const [code,setCode]=useState(""),[loaded,setLoaded]=useState(false),[drops,setDrops]=useState<Drop[]>([]),[selected,setSelected]=useState(""),[slot,setSlot]=useState(""),[qty,setQty]=useState<Record<string,number>>({}),[reservation,setReservation]=useState(false),[receipt,setReceipt]=useState<Receipt|null>(null),[url,setUrl]=useState(""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[state,setState]=useState("");
 const guard=useRef(false),drop=drops.find(d=>d.id===selected),total=Object.values(qty).reduce((a,b)=>a+b,0);
 const work=useCallback(async(fn:()=>Promise<void>)=>{if(guard.current)return;guard.current=true;setBusy(true);try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Unable to complete request; keep your test pass.");}finally{guard.current=false;setBusy(false);}},[]);
 const check=useCallback(async(c:string)=>{const r=await send(c,"status");setReceipt(r?.receipt??null);setState(r?.state??"");setMsg(r?.review?"Payment requires review. Do not start another order.":r?.receipt?r.receipt.status==="cancelled"?"Order cancelled.":"Payment verified.":r?.state==="released"?"Reservation released.":"Payment not confirmed yet.");},[]);
 const load=useCallback(async(c:string)=>work(async()=>{const r=await send(c,"catalog");sessionStorage.setItem(storage,c);setCode(c);setLoaded(true);setDrops(r.drops);setReservation(!!r.reservationId);setUrl("");if(r.reservationId)await check(c);else setMsg("Choose a drop and build your bag.");}),[work,check]);
 useEffect(()=>{void Promise.resolve().then(()=>{try{const c=sessionStorage.getItem(storage);if(c)void load(c);}catch{/* manual pass entry remains available */}});},[load]);
 async function checkout(resume:boolean){await work(async()=>{
  setUrl("");
  try{const r=await send(code,resume?"resume":"reserve",resume?{}:{drop:drop!.id,slot,lines:drop!.items.filter(i=>qty[i.id]>0).map(i=>({menu_id:i.id,quantity:qty[i.id],quoted_price_cents:i.price_cents}))});setReservation(true);setState(r.state);if(r.url){if(!isTestCheckoutUrl(r.url))throw Error("Unexpected Stripe URL");setUrl(r.url);setMsg("Your test checkout is ready.");}else await check(code);}
  catch(e){try{const r=await send(code,"catalog");setReservation(!!r.reservationId);}catch{/* keep saved pass */}throw e;}
 });}
 return <section className="checkout"><h2>Guest checkout</h2><p>No customer account needed. Sandbox test pass required; use test cards only.</p>
 <label>Guest test pass<input type="password" autoComplete="off" spellCheck={false} maxLength={64} disabled={busy||loaded} value={code} onChange={e=>setCode(e.target.value)}/></label>
 {!loaded&&<button className="cta" disabled={busy||!/^[a-f0-9]{64}$/.test(code.trim())} onClick={()=>load(code.trim())}>Load menu / recover order</button>}
 {loaded&&!reservation&&<><label>Drop<select value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);setSlot("");setQty({});}}><option value="">Choose a drop</option>{drops.map(d=><option key={d.id} value={d.id}>{d.label} · {d.remaining} left</option>)}</select></label>{drop&&<><p>{total}/4 potatoes</p>{drop.items.map(i=><article className="item" key={i.id}><h3>{i.name}</h3><p>{usd(i.price_cents)}</p><div className="stepper"><button disabled={busy||!qty[i.id]} onClick={()=>setQty(p=>({...p,[i.id]:Math.max(0,(p[i.id]??0)-1)}))}>−</button><span>{qty[i.id]??0}</span><button disabled={busy||total>=4||total>=drop.remaining||(qty[i.id]??0)>=i.remaining} onClick={()=>setQty(p=>({...p,[i.id]:(p[i.id]??0)+1}))}>+</button></div></article>)}<label>Pickup interval<select disabled={busy} value={slot} onChange={e=>setSlot(e.target.value)}><option value="">Choose</option>{drop.slots.map(s=><option key={s.id} value={s.id} disabled={s.remaining<total}>{date(s.starts_at)} · {s.remaining} left</option>)}</select></label><p>Total: {usd(drop.items.reduce((n,i)=>n+(qty[i.id]??0)*i.price_cents,0))}</p><button className="cta" disabled={busy||!slot||!total||total>(drop.slots.find(s=>s.id===slot)?.remaining??0)} onClick={()=>checkout(false)}>Continue to secure checkout</button></>}</>}
 {reservation&&<><button disabled={busy||state==="converted"||state==="released"} onClick={()=>checkout(true)}>Resume saved checkout</button><button disabled={busy} onClick={()=>work(()=>check(code))}>Check payment / receipt</button></>}
 {url&&state==="held"&&<a className="owner-secondary owner-link" href={url} rel="noreferrer">Open Stripe sandbox checkout</a>}
 {receipt&&<div className="notice"><h2>{receipt.status==="cancelled"?"Order cancelled":"Order receipt"}</h2><p>{receipt.orderId}</p><p>{receipt.drop}</p>{receipt.status!=="cancelled"&&<p>Pickup {date(receipt.pickupStartsAt)} – {date(receipt.pickupEndsAt)}</p>}{receipt.lines.map((l,i)=><p key={i}>{l.quantity} × {l.name} · {usd(l.quantity*l.unitCents)}</p>)}<p>Original payment {usd(receipt.subtotalCents)}</p><p>Verified refunds {usd(receipt.refundedCents??0)}</p><p>Net paid {usd(receipt.netPaidCents??receipt.subtotalCents)}</p><p>Status: {receipt.status}</p></div>}
 <p role="status">{msg}</p>{loaded&&<button disabled={busy} onClick={()=>{if(window.confirm("Forget this test pass on this browser? Keep a copy to recover the same order. This does not cancel a reservation.")){sessionStorage.removeItem(storage);setLoaded(false);setCode("");setDrops([]);setReservation(false);setReceipt(null);setUrl("");setState("");setMsg("");setSelected("");setSlot("");setQty({});}}}>Use a different test pass</button>}
 </section>;
}

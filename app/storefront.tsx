"use client";
import {useRef,useState} from "react";
import {MENU,RULES,DEMO_DROPS,DEMO_SLOTS,validateCart,type MenuId,type Line} from "../lib/rules";

export default function Demo(){
  const [drop,setDrop]=useState("pilot");
  const [qty,setQty]=useState<Partial<Record<MenuId,number>>>({});
  const [slot,setSlot]=useState("");
  const [review,setReview]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const requestVersion=useRef(0);
  const lines:Line[]=MENU.flatMap(m=>{const q=qty[m.id]??0;return q>0?[{dropId:drop,menuId:m.id,quantity:q}]:[]});
  const total=lines.reduce((n,l)=>n+l.quantity,0);
  const validation=validateCart(lines);
  function invalidate(){requestVersion.current++;setReview(false);setBusy(false);setError("");}
  function adjust(id:MenuId,delta:number){
    invalidate();
    setQty(prev=>{
      const count=Object.values(prev).reduce((n,q)=>n+(q??0),0);
      if(delta>0&&count>=RULES.maxPotatoes)return prev;
      return {...prev,[id]:Math.max(0,(prev[id]??0)+delta)};
    });
  }
  async function reviewBag(){
    if(!validation.ok||!slot||busy)return;
    const version=++requestVersion.current;
    setBusy(true);setReview(false);setError("");
    try{
      const res=await fetch("/api/demo/review",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dropId:drop,slotId:slot,lines})});
      const body=await res.json();
      if(version!==requestVersion.current)return;
      if(!res.ok||body.ok!==true){setError(typeof body.reason==="string"?body.reason:"Could not review this bag.");return;}
      if(body.quantity!==total||body.dropId!==drop||body.slotId!==slot||body.orderCreated!==false||body.paymentCollected!==false){setError("Unexpected preview response.");return;}
      setReview(true);
    }catch{if(version===requestVersion.current)setError("Connection interrupted. Please try again.");}
    finally{if(version===requestVersion.current)setBusy(false);}
  }
  return <section className="order">
    <div className="sectionhead"><div><p className="eyebrow">01 / SAMPLE DROP</p><h2>Choose your drop</h2></div>
      <label>Demo drop<select value={drop} onChange={e=>{invalidate();setDrop(e.target.value);setQty({});setSlot("")}}>{DEMO_DROPS.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
    </div>
    <p className="muted">Sample schedule only. One drop per checkout. Changing drops clears the cart.</p>
    <p className="eyebrow">02 / THE SIGNATURE SIX</p>
    <div className="menu">{MENU.map((m,i)=><article key={m.id} className="item"><span className="num">0{i+1}</span><h3>{m.name}</h3><p>Price and recipe pending approval</p><div className="stepper"><button type="button" aria-label={"Remove "+m.name} disabled={!qty[m.id]} onClick={()=>adjust(m.id,-1)}>−</button><span aria-live="polite">{qty[m.id]??0}</span><button type="button" aria-label={"Add "+m.name} disabled={total>=RULES.maxPotatoes} onClick={()=>adjust(m.id,1)}>+</button></div></article>)}</div>
    <div className="checkout"><p className="eyebrow">03 / PICKUP &amp; GUEST CHECKOUT</p><h2>Your bag <span>{total}/{RULES.maxPotatoes}</span></h2>
      <label>Illustrative pickup time<select value={slot} onChange={e=>{invalidate();setSlot(e.target.value)}}><option value="">Select a 20-minute interval</option>{DEMO_SLOTS.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      <p className="muted">Guest checkout will not require an account. No personal information is collected in this preview.</p>
      <button type="button" className="cta" disabled={!validation.ok||!slot||busy} onClick={reviewBag}>{busy?"Checking sample bag…":"Review sample bag"}</button>
      {error&&<div role="alert" className="notice">{error}</div>}
      {review&&validation.ok&&slot&&<div role="status" className="notice"><strong>Sample bag checked — not an order.</strong><ul>{lines.map(l=><li key={l.menuId}>{MENU.find(m=>m.id===l.menuId)?.name} × {l.quantity}</li>)}</ul><p>{DEMO_SLOTS.find(s=>s.id===slot)?.label} · {validation.quantity} potatoes · No charges or reservations.</p></div>}
    </div>
  </section>
}

"use client";
import {useRef,useState} from "react";
import type {MenuV2QuoteRequest} from "../../lib/menu-v2-quote-request";
import type {kitchenPreview} from "../../lib/menu-v2-kitchen";
import {dollars} from "../../lib/menu-v2";
import ReservationRecovery from "../owner/reservation-recovery-v2";
type Kitchen=ReturnType<typeof kitchenPreview>;
const oz=(sixteenths:number)=>String(sixteenths/16)+" oz";
export default function KitchenRehearsal({request,localSubtotal}:{request:MenuV2QuoteRequest;localSubtotal:number}){
 const [data,setData]=useState<Kitchen|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const guard=useRef(false);
 async function check(){
  if(guard.current)return;guard.current=true;setBusy(true);setError("");setData(null);
  try{
   const res=await fetch("/api/owner/menu-v2/quote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request),cache:"no-store",signal:AbortSignal.timeout(10000)});
   const result=await res.json();
   if(!res.ok||!result.ok){setError(result.code==="PH_STALE_MENU_V2"?"Saved menu changed. Reload this drop preview and rebuild the bag.":res.status===401||res.status===403?"Owner session expired. Sign in again.":"Server quote could not be verified.");return;}
   if(result.previewOnly!==true||result.version!==request.version||result.kitchen?.previewOnly!==true||result.kitchen.version!==request.version||result.quote?.subtotalCents!==localSubtotal||result.kitchen.subtotalCents!==localSubtotal){setError("Preview totals do not match the server. Reload before proceeding.");return;}
   setData(result.kitchen as Kitchen);
  }catch{setError("Server quote unavailable. Try again.");}finally{guard.current=false;setBusy(false);}
 }
 return <section className="ph-custom-section ph-kitchen-rehearsal"><div className="ph-custom-title"><h2>Kitchen preview</h2><button disabled={busy} onClick={check}>{busy?"Checking…":data?"Recheck server quote":"Verify server quote"}</button></div>
 <small className="muted">Owner quote verification · no payment</small>{error&&<p role="alert">{error}</p>}
 {data&&<><p role="status"><strong>Server verified · {dollars(data.subtotalCents)} before tax</strong></p><p>{data.jumboPotatoes} jumbo potatoes · {data.separateContainers} separate topping containers</p>
 <details open><summary>Potato tickets ({data.tickets.length})</summary>{data.tickets.map(t=><article key={t.number} className="ph-kitchen-ticket"><h3>#{t.number} · {t.label}</h3>{t.modifiers.filter(m=>m.portion!=="regular"||m.slot!==m.ingredient||m.side).map(m=><p key={m.slot}>{m.label} · {m.portion==="none"?"REMOVE":m.portion.toUpperCase()}{m.side?" · ON SIDE":""}</p>)}<ul>{t.ingredients.map(i=><li key={i.key}>{i.label} · {oz(i.sixteenths)}{i.placement==="container"?" · separate container":""}</li>)}</ul>{t.combo&&<p>Combo: {t.combo.drinkLabel} + {t.combo.dessertLabel}</p>}{t.notes&&<p><strong>Customer note:</strong> {t.notes}</p>}</article>)}</details>
 <details><summary>Prepared ingredient totals</summary><div className="ph-kitchen-demand">{data.prepared.map(p=><article key={p.key}><strong>{p.label}</strong><span>{oz(p.totalSixteenths)} total</span><small>{oz(p.onPotatoSixteenths)} on potatoes · {oz(p.containerSixteenths)} in topping containers · {oz(p.sideSixteenths)} in standalone sides</small></article>)}</div></details>
 <details><summary>Sides, drinks &amp; dessert</summary><ul>{data.sides.map(s=><li key={s.key}>{s.count} × {s.label} ({s.size})</li>)}{data.drinks.map(d=><li key={d.key}>{d.count} × {d.label} ({d.comboCount} combo, {d.standaloneCount} separate)</li>)}{data.dessert&&<li>{data.dessert.count} × {data.dessert.label}</li>}</ul>{!data.sides.length&&!data.drinks.length&&!data.dessert&&<p>None selected.</p>}</details>
 <ReservationRecovery drop={request.dropId} request={request} subtotal={localSubtotal}/>
 </>}
 </section>;
}

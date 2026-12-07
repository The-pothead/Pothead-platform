"use client";
import {useEffect,useRef,useState} from "react";
import {orderStatusLabel,kitchenOrderActions} from "../../lib/owner-dashboard";
type Drop={id:string;label:string;status:string;slots:{id:string;starts_at:string;ends_at:string}[]};
type Count={status:string;orders:number;potatoes:number};
type Production={menu_item_id:string;name:string;to_prepare:number|null;preparing:number|null;ready:number|null;collected:number|null};
type Requirement={inventory_item_id:string;name:string;unit:string;allocated:number;planned_used:number;released:number;untracked_allocated:number};
type Slot={id:string;starts_at:string;ends_at:string;capacity_potatoes:number;booked:number;confirmed_orders:number;preparing_orders:number;ready_orders:number;collected_orders:number;cancelled_orders:number};
type PickupContact={first_name:string;last_name:string;phone:string;vehicle_make:string;vehicle_model:string;vehicle_color:string;vehicle_revision?:number};
type Order={pickup_contact?:PickupContact|null;id:string;mode?:string;status:string;quantity:number;starts_at:string;ends_at:string;items:{name:string;quantity:number}[]};
type Snapshot={counts:Count[];production:Production[];requirements:Requirement[];slots:Slot[];queue_total:number;queue:Order[]};
const statuses=["all","confirmed","preparing","ready","collected","cancelled"];
const fmt=(s:string)=>new Date(s).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
const number=(n:number|null)=>new Intl.NumberFormat("en-US",{maximumFractionDigits:3}).format(n??0);
async function send(body:unknown,signal?:AbortSignal){const r=await fetch("/api/owner/demo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal}),b=await r.json();if(!r.ok||!b.ok)throw Error(r.status===403?"Owner session expired. Sign in again.":b.code??"Kitchen request failed");return b.result;}
export default function KitchenManager({drops,refresh,active,openPayment,target}:{drops:Drop[];refresh:()=>Promise<void>;active:boolean;openPayment:(drop:string,order:string)=>void;target:{drop:string}|null}){
 const [dropId,setDropId]=useState(""),[slot,setSlot]=useState(""),[status,setStatus]=useState("all"),[offset,setOffset]=useState(0),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const [view,setView]=useState<"pickup"|"prep">("pickup");
 const [query,setQuery]=useState(""),[search,setSearch]=useState<{total:number;queue:Order[]}|null>(null),[submittedQuery,setSubmittedQuery]=useState("");
 const guard=useRef(false),readSequence=useRef(0),handledTarget=useRef<typeof target>(null);
 const [stale,setStale]=useState(false),[updated,setUpdated]=useState("");
 const drop=drops.find(d=>d.id===dropId);

 const targetAvailable=!!target&&drops.some(d=>d.id===target.drop);
 useEffect(()=>{
  if(!active||!target||!targetAvailable||busy||handledTarget.current===target)return;
  let cancelled=false;
  void Promise.resolve().then(async()=>{
   if(cancelled||guard.current||handledTarget.current===target)return;
   handledTarget.current=target;guard.current=true;++readSequence.current;setBusy(true);setDropId(target.drop);setSlot("");setStatus("all");setOffset(0);setView("pickup");setQuery("");setSearch(null);setSubmittedQuery("");setSnapshot(null);setStale(true);setUpdated("");setMsg("Loading selected drop…");
   try{const result=await send({action:"kitchen",drop:target.drop,slot:null,status:"all",offset:0});setSnapshot(result);setUpdated(new Date().toISOString());setStale(false);setMsg("Kitchen snapshot loaded.");}
   catch(e){setMsg(e instanceof Error?e.message:"Kitchen request failed");}
   finally{guard.current=false;setBusy(false);}
  });
  return ()=>{cancelled=true;};
 },[active,target,targetAvailable,busy]);
 const scopeAvailable=!!drop&&(!slot||drop.slots.some(s=>s.id===slot));
 useEffect(()=>{
  if(!active||!dropId||!scopeAvailable)return;
  let controller:AbortController|null=null;
  const update=()=>{
   if(document.visibilityState!=="visible"||guard.current||controller)return;
   const request=new AbortController();controller=request;
   const seq=++readSequence.current;
   void (async()=>{
    try{
     const result=await send({action:"kitchen",drop:dropId,slot:slot||null,status,offset},request.signal);
     const matches=submittedQuery?await send({action:"pickup_search",drop:dropId,slot:slot||null,query:submittedQuery},request.signal):null;
     if(request.signal.aborted||seq!==readSequence.current)return;
     setSnapshot(result);setSearch(matches);setUpdated(new Date().toISOString());setStale(false);setMsg("Kitchen snapshot refreshed.");
    }catch(e){if(!request.signal.aborted&&seq===readSequence.current){setStale(true);setMsg(e instanceof Error?e.message:"Kitchen refresh failed.");}}
    finally{if(controller===request)controller=null;}
   })();
  };
  const timer=window.setInterval(update,30000);
  window.addEventListener("focus",update);document.addEventListener("visibilitychange",update);
  return ()=>{window.clearInterval(timer);window.removeEventListener("focus",update);document.removeEventListener("visibilitychange",update);controller?.abort();};
 },[active,dropId,scopeAvailable,slot,status,offset,submittedQuery]);
 async function fetchPage(nextOffset:number,selection={drop:dropId,slot,status}){const result=await send({action:"kitchen",drop:selection.drop,slot:selection.slot||null,status:selection.status,offset:nextOffset});setSnapshot(result);setOffset(nextOffset);setUpdated(new Date().toISOString());setStale(false);}
 async function work(fn:()=>Promise<void>){if(guard.current)return;guard.current=true;++readSequence.current;setBusy(true);try{await fn();}catch(e){setStale(true);setMsg(e instanceof Error?e.message:"Kitchen request failed");}finally{guard.current=false;setBusy(false);}}
 async function fetchSearch(q:string){const r=await send({action:"pickup_search",drop:dropId,slot:slot||null,query:q});setSearch(r);setSubmittedQuery(q);setUpdated(new Date().toISOString());}
 function findPickup(){return work(async()=>{setSearch(null);setSubmittedQuery("");setView("pickup");await fetchSearch(query.trim());setMsg("Pickup search refreshed.");});}
 function load(nextOffset=0){return work(async()=>{setSnapshot(null);setSearch(null);await fetchPage(nextOffset);if(submittedQuery)await fetchSearch(submittedQuery);setMsg("Kitchen snapshot refreshed.");});}
 async function advance(o:Order,target:string){if(stale||!active||!scopeAvailable)return;if(target==="collected"&&!window.confirm("Confirm the customer and vehicle or order reference match before marking this order collected."))return;if(target==="cancelled"&&!window.confirm("Cancel this unstarted test order and release its allocation?"))return;await work(async()=>{setSnapshot(null);setSearch(null);await send({action:"transition",order:o.id,target});await fetchPage(0);if(submittedQuery)await fetchSearch(submittedQuery);setMsg("Order updated.");try{await refresh();}catch{setMsg("Order updated. Refresh the main dashboard separately.");}});}
 function invalidate(){++readSequence.current;setSearch(null);setQuery("");setSubmittedQuery("");setSnapshot(null);setOffset(0);setMsg("");setUpdated("");setStale(false);}
 function selectScope(nextDrop:string,nextSlot:string,nextStatus:string){if(guard.current)return;setDropId(nextDrop);setSlot(nextSlot);setStatus(nextStatus);invalidate();if(nextDrop)void work(async()=>{await fetchPage(0,{drop:nextDrop,slot:nextSlot,status:nextStatus});setMsg("Kitchen snapshot loaded.");});}
 function print(){window.print();}
 const visibleQueue=search?.queue??snapshot?.queue??[];
 function orderCard(o:Order){return <article className="item" key={o.id}><div className="owner-card-heading"><h4>{fmt(o.starts_at)} CT</h4><span className="owner-status" data-status={o.status}>{orderStatusLabel(o.status)}</span></div><p className="muted">{o.mode==="stripe_test"?"Sandbox payment":o.mode==="demo"?"Fictional order":"Order mode not verified"}</p><details className="kitchen-order-reference"><summary>Order reference</summary><p className="kitchen-order-id">{o.id}</p></details><p className="kitchen-print-reference">{o.id}</p>{o.pickup_contact&&<div className="kitchen-controls kitchen-contact-card"><p><strong>{o.pickup_contact.first_name} {o.pickup_contact.last_name}</strong></p><p>Pickup vehicle: <strong>{o.pickup_contact.vehicle_color} {o.pickup_contact.vehicle_make} {o.pickup_contact.vehicle_model}</strong>{(o.pickup_contact.vehicle_revision??0)>0&&" · Updated by customer"}</p><p>Phone: {o.pickup_contact.phone}</p></div>}{o.mode==="stripe_test"&&!o.pickup_contact&&["confirmed","preparing","ready"].includes(o.status)&&<p className="muted">No pickup contact recorded (legacy sandbox order).</p>}<p>{o.quantity} potatoes</p>{o.items.map((i,index)=><p key={index}>{i.quantity} × {i.name}</p>)}<div className="kitchen-controls">{kitchenOrderActions(o.status,o.mode).map(target=><button className="cta" disabled={busy||stale||!scopeAvailable} key={target} onClick={()=>advance(o,target)}>{target==="collected"?"Mark as collected":target==="ready"?"Mark as ready":target==="preparing"?"Start preparing":target}</button>)}{o.mode==="stripe_test"&&<button disabled={busy||stale||!scopeAvailable} onClick={()=>openPayment(dropId,o.id)}>View payment</button>}</div></article>;}
 return <section className="order kitchen-manager"><h2>Service workspace</h2>{!drop&&<p className="muted">Choose a drop to get started.</p>}<div className="owner-queue-tabs kitchen-controls" aria-label="Kitchen view"><button aria-pressed={view==="pickup"} className={view==="pickup"?"selected":""} onClick={()=>setView("pickup")}>Pickup queue</button><button aria-pressed={view==="prep"} className={view==="prep"?"selected":""} onClick={()=>setView("prep")}>Preparation &amp; stock</button></div>
 <div className="kitchen-controls kitchen-scope"><label>Drop<select disabled={busy} value={dropId} onChange={e=>selectScope(e.target.value,"",status)}><option value="">Choose a drop</option>{drops.map(d=><option key={d.id} value={d.id}>{d.label} · {d.status}</option>)}</select></label><label>Pickup interval<select disabled={busy||!drop} value={slot} onChange={e=>selectScope(dropId,e.target.value,status)}><option value="">All intervals</option>{drop?.slots.map(s=><option key={s.id} value={s.id}>{fmt(s.starts_at)}</option>)}</select></label><label>Queue status<select value={status} disabled={busy||!drop} onChange={e=>selectScope(dropId,slot,e.target.value)}>{statuses.map(s=><option key={s} value={s}>{s==="all"?"All statuses":orderStatusLabel(s)}</option>)}</select></label><button className="cta" disabled={busy||!drop} onClick={()=>load()}>Refresh workspace</button><p role="status">{msg}</p><p className="muted">{updated?"Updated "+fmt(updated)+" CT":"No current snapshot"} · Auto-refresh every 30s while visible</p>{stale&&<p role="alert" className="notice">Kitchen data could not be verified. Order actions and printing are paused until a successful refresh.</p>}</div><form className="kitchen-controls kitchen-search" data-view-visible={view==="pickup"} onSubmit={e=>{e.preventDefault();if(!busy&&drop&&query.trim())void findPickup();}}><label>Find active pickup<input value={query} maxLength={160} disabled={busy||!drop} placeholder="White Ford, customer name or order reference" onChange={e=>{++readSequence.current;setQuery(e.target.value);setSearch(null);setSubmittedQuery("");}}/></label><button type="submit" disabled={busy||!drop||!query.trim()}>Search pickups</button>{query&&<button type="button" disabled={busy} onClick={()=>{++readSequence.current;setSearch(null);setSubmittedQuery("");setQuery("");}}>Clear search</button>}</form>{search&&view==="pickup"&&<div className="kitchen-controls"><h3>Pickup matches</h3><p>Search: {submittedQuery}</p><p>{search.total} active matches{search.total>50?" — refine your search":""}. Confirm customer name or order reference if vehicles match.</p>{!visibleQueue.length&&<p>No active pickups match this search. Check the selected drop and pickup interval or try an order reference.</p>}{visibleQueue.map(orderCard)}</div>}
 {snapshot&&<div className="kitchen-print"><h3>{drop?.label}</h3><p>{slot?"Selected pickup interval: "+fmt(drop?.slots.find(s=>s.id===slot)?.starts_at??""):"All pickup intervals"} · sandbox orders</p><button className="cta kitchen-controls" disabled={busy||stale||!scopeAvailable} onClick={print}>Print prep sheet</button>
 <div className="menu kitchen-counts">{statuses.slice(1).map(s=>{const c=snapshot.counts.find(c=>c.status===s);return <article key={s} className="item kitchen-count-card"><div className="kitchen-count-print"><h4>{orderStatusLabel(s)}</h4><p>{c?.potatoes??0} potatoes · {c?.orders??0} orders</p></div><button className="kitchen-controls kitchen-count-action" disabled={busy||!drop} aria-pressed={status===s&&view==="pickup"&&!search} onClick={()=>{setView("pickup");selectScope(dropId,slot,s);}}><span>{orderStatusLabel(s)}</span><strong>{c?.orders??0} orders</strong><small>{c?.potatoes??0} potatoes</small></button></article>;})}</div>
 <div className="kitchen-prep-view" data-view-visible={view==="prep"}><h3>Production by potato</h3><div className="kitchen-table"><table><thead><tr><th>Potato</th><th>To prep</th><th>Preparing</th><th>Ready</th><th>Collected</th></tr></thead><tbody>{snapshot.production.map(p=><tr key={p.menu_item_id+":"+p.name}><th>{p.name}</th><td>{number(p.to_prepare)}</td><td>{number(p.preparing)}</td><td>{number(p.ready)}</td><td>{number(p.collected)}</td></tr>)}</tbody></table>{!snapshot.production.length&&<p>No noncancelled orders.</p>}</div>
 <h3>Ingredients &amp; packaging</h3><p>Allocated quantities still need preparation. Planned used quantities are recipe estimates, not measured physical consumption. Released quantities are cancelled requirements, not additional stock.</p><div className="kitchen-table"><table><thead><tr><th>Item</th><th>Allocated</th><th>Planned used</th><th>Released</th></tr></thead><tbody>{snapshot.requirements.map(r=><tr key={r.inventory_item_id+":"+r.name+":"+r.unit}><th>{r.name} ({r.unit}){r.untracked_allocated>0&&<small> · {number(r.untracked_allocated)} untracked</small>}</th><td>{number(r.allocated)}</td><td>{number(r.planned_used)}</td><td>{number(r.released)}</td></tr>)}</tbody></table>{!snapshot.requirements.length&&<p>No ingredient requirements.</p>}</div>
 <h3>Pickup schedule</h3>{snapshot.slots.map(s=><article className="item" key={s.id}><h4>{fmt(s.starts_at)} – {fmt(s.ends_at)}</h4><p>{s.booked}/{s.capacity_potatoes} potatoes booked · {s.confirmed_orders} awaiting prep · {s.preparing_orders} preparing · {s.ready_orders} ready · {s.collected_orders} collected · {s.cancelled_orders} cancelled orders</p></article>)}
 </div><div className="kitchen-queue-view" data-view-visible={view==="pickup"&&!search}><h3>Pickup queue · {status==="all"?"All":orderStatusLabel(status)}</h3><p>{snapshot.queue_total} matching orders · {snapshot.queue.length?offset+1:0}–{offset+snapshot.queue.length} shown</p>{!snapshot.queue.length&&<p className="muted">No orders match this selection.</p>}{snapshot.queue.map(orderCard)}<div className="kitchen-controls"><button disabled={busy||offset===0} onClick={()=>load(Math.max(0,offset-50))}>Previous 50</button><button disabled={busy||offset+50>=snapshot.queue_total} onClick={()=>load(offset+50)}>Next 50</button></div><p className="muted">Queue is paginated. Printed sheet includes the loaded queue page and all selected preparation totals. Customer contact details are excluded.</p></div></div>}
 </section>;
}

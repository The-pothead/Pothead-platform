"use client";
import {useState} from "react";
import DropManager from "./drop-manager";
import MenuManager from "./menu-manager";
import StockManager from "./stock-manager";
import KitchenManager from "./kitchen-manager";
import FinanceManager from "./finance-manager";
type Item={id:string;name:string;price_cents:number;remaining:number};
type Slot={id:string;starts_at:string;ends_at:string;remaining:number};
type Drop={id:string;label:string;status:string;capacity:number;remaining:number;items:Item[];slots:Slot[]};
type Order={id:string;drop:string;status:string;quantity:number;subtotal_cents:number;pickup:string;items:{name:string;quantity:number}[];requirements:{name:string;quantity:number;unit:string;state:string}[]};
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const time=(s:string)=>new Date(s).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
export default function DemoOperations(){
 const [drops,setDrops]=useState<Drop[]>([]),[orders,setOrders]=useState<Order[]>([]),[dropId,setDropId]=useState(""),[slot,setSlot]=useState(""),[qty,setQty]=useState<Record<string,number>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState("Load the fictional catalog to begin."),[retryKey,setRetryKey]=useState(""),[loaded,setLoaded]=useState(false);
 const [guestPass,setGuestPass]=useState("");
 async function issuePass(){setBusy(true);try{const r=await mutate({action:"issue_guest_pass"});setGuestPass(r.code);setMessage("Guest test pass created; expires in 24 hours.");}catch(e){setMessage(e instanceof Error?e.message:"Pass creation failed.");}finally{setBusy(false);}}
 const drop=drops.find(d=>d.id===dropId),total=Object.values(qty).reduce((a,b)=>a+b,0);
 async function refresh(){
  const r=await fetch("/api/owner/demo",{cache:"no-store"}),b=await r.json();
  if(!r.ok||!b.ok)throw Error("Preview unavailable. Check session and fixture setup.");
  setDrops(b.drops);setOrders(b.orders);setLoaded(true);
 }
 async function load(){setBusy(true);try{await refresh();setMessage("Fictional data loaded.");}catch(e){setMessage(e instanceof Error?e.message:"Preview unavailable.");}finally{setBusy(false);}}
 async function mutate(body:unknown){const r=await fetch("/api/owner/demo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"Request failed. Retry the same cart if the outcome is uncertain.");return b.result;}
 async function place(){
  if(!drop||!slot||total<1||total>4||busy)return;
  const key=retryKey||crypto.randomUUID();setRetryKey(key);setBusy(true);
  try{const result=await mutate({action:"place",drop:drop.id,slot,key,lines:drop.items.filter(i=>qty[i.id]>0).map(i=>({menu_id:i.id,quantity:qty[i.id],quoted_price_cents:i.price_cents}))});setMessage("Demo receipt: "+result.order_id+" · "+money(result.subtotal_cents)+" · no payment.");setQty({});setRetryKey("");await refresh();}
  catch(e){setMessage(e instanceof Error?e.message:"Request failed.");}
  finally{setBusy(false);}
 }
 async function transition(order:string,target:string){setBusy(true);try{await mutate({action:"transition",order,target});await refresh();setMessage("Demo status updated.");}catch(e){setMessage(e instanceof Error?e.message:"Request failed.");}finally{setBusy(false);}}
 function edit(){setRetryKey("");}
 return <section className="order"><p className="eyebrow">ISOLATED TEST WORKSPACE</p><h2>Demo checkout &amp; kitchen queue</h2><div className="notice">Fictional orders only. This owner-authorized harness simulates guest checkout; no customer account, contact details, real stock or payments.</div><button className="cta" disabled={busy} onClick={load}>Load / refresh test data</button><p role="status">{message}</p><div className="checkout"><h3>Guest checkout test</h3><p className="muted">Create a single-use test pass, then open the guest checkout from a separate browser or after signing out.</p><button className="cta" disabled={busy} onClick={issuePass}>Create guest test pass</button>{guestPass&&<><label>Copy test pass<input readOnly value={guestPass} onFocus={e=>e.target.select()}/></label><a href="/guest" style={{textDecoration:"underline"}}>Open guest checkout</a></>}</div>
 {loaded&&<><MenuManager/><StockManager/><KitchenManager drops={drops} refresh={refresh}/><FinanceManager drops={drops}/><DropManager drops={drops} refresh={refresh}/><label>Test drop<select disabled={busy} value={dropId} onChange={e=>{edit();setDropId(e.target.value);setSlot("");setQty({});}}><option value="">Choose a drop</option>{drops.map(d=><option key={d.id} value={d.id}>{d.label} · {d.remaining}/{d.capacity} remaining</option>)}</select></label>
 {drop&&<><p>Test pricing only · {total}/4 potatoes</p><div className="menu">{drop.items.map(i=><article className="item" key={i.id}><h3>{i.name}</h3><p>{money(i.price_cents)} · {i.remaining} available</p><div className="stepper"><button disabled={busy||!qty[i.id]} aria-label={"Remove "+i.name} onClick={()=>{edit();setQty(p=>({...p,[i.id]:Math.max(0,(p[i.id]??0)-1)}));}}>−</button><span>{qty[i.id]??0}</span><button disabled={busy||total>=4||(qty[i.id]??0)>=i.remaining} aria-label={"Add "+i.name} onClick={()=>{edit();setQty(p=>({...p,[i.id]:(p[i.id]??0)+1}));}}>+</button></div></article>)}</div><label>Pickup interval<select disabled={busy} value={slot} onChange={e=>{edit();setSlot(e.target.value);}}><option value="">Choose a slot</option>{drop.slots.map(s=><option key={s.id} value={s.id}>{time(s.starts_at)} · {s.remaining} remaining</option>)}</select></label><button className="cta" disabled={busy||!slot||!total||drop.status!=="published"} onClick={place}>{retryKey?"Retry same demo order":"Submit fictional order"}</button></>}
 <h2>Order queue</h2>{!orders.length&&<p>No demo orders yet.</p>}{orders.map(o=><article className="item" key={o.id}><h3>{o.drop} · {o.status}</h3><p>{time(o.pickup)} · {o.quantity} potatoes · {money(o.subtotal_cents)}</p><p>{o.id}</p>{o.items.map(i=><p key={i.name}>{i.quantity} × {i.name}</p>)}<p>Planned requirements:</p>{o.requirements.map(r=><p key={r.name}>{r.quantity} {r.unit} {r.name} · {r.state}</p>)}{(o.status==="confirmed"?["preparing","cancelled"]:o.status==="preparing"?["ready"]:o.status==="ready"?["collected"]:[]).map(target=><button key={target} className="cta" disabled={busy} onClick={()=>transition(o.id,target)}>{target}</button>)}</article>)}</>}
 </section>;
}

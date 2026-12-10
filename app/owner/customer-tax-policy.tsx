"use client";
import {useRef,useState} from "react";
import {dollars} from "../../lib/menu-v2";
const kinds=["potato","topping","container","combo","side","drink"] as const;
const labels={potato:"Potatoes",topping:"Paid toppings",container:"Container fees",combo:"Meal combos",side:"Sides",drink:"Drinks"};
type Policy={mode:"fictional_no_tax"|"configured";rateBasisPoints:number;rounding:"order_half_up"|"line_half_up";taxable:Record<typeof kinds[number],boolean>;jurisdictionNote:string};
type Status={dropId:string;revision:number;policy:Policy|null;locked:boolean;publishReady:boolean;previewOnly:true};
type Totals={subtotalCents:number;taxableCents:number;taxCents:number;totalCents:number;previewOnly:true};
const zero=():Policy=>({mode:"fictional_no_tax",rateBasisPoints:0,rounding:"order_half_up",taxable:{potato:false,topping:false,container:false,combo:false,side:false,drink:false},jurisdictionNote:"Fictional sandbox only; no sales tax collected."});
const cents=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const sample=[{id:"example-potato",kind:"potato",cents:999},{id:"example-topping",kind:"topping",cents:150},{id:"example-container",kind:"container",cents:50},{id:"example-drink",kind:"drink",cents:249}];
export default function CustomerTaxPolicy({drop,revision}:{drop:string;revision:number}){
 const [state,setState]=useState<Status|null>(null),[policy,setPolicy]=useState<Policy>(zero),[busy,setBusy]=useState(false),[error,setError]=useState(""),[totals,setTotals]=useState<Totals|null>(null);
 const lock=useRef(false);
 async function run(action:"read"|"save"|"preview"){
  if(lock.current)return;
  if(action==="save"&&!window.confirm(policy.mode==="fictional_no_tax"?"Confirm fictional zero-tax sandbox policy?":"Save this calculation-only candidate? It cannot authorize payments."))return;
  lock.current=true;setBusy(true);setError("");setTotals(null);
  try{
   const r=await fetch("/api/owner/menu-v2/tax",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,drop,revision,...(action==="read"?{}:{payload:action==="save"?policy:sample})}),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"PH_REQUEST_FAILED");
   if(action==="preview"){const t=b.result as Totals;if(!t||t.previewOnly!==true||![t.subtotalCents,t.taxableCents,t.taxCents,t.totalCents].every(cents)||t.subtotalCents+t.taxCents!==t.totalCents||t.taxableCents>t.subtotalCents)throw Error("PH_REQUEST_FAILED");setTotals(t);}
   else{const s=b.result as Status;if(!s||s.dropId!==drop||s.revision!==revision||s.previewOnly!==true)throw Error("PH_REQUEST_FAILED");setState(s);setPolicy(s.policy??zero());}
  }catch{setError("Tax policy or calculation could not be verified. Check the saved policy before retrying.");}
  finally{lock.current=false;setBusy(false);}
 }
 const locked=busy||!!state?.locked;
 return <section className="ph-v2-drop-group"><h4>Tax policy · sandbox</h4><p>Choose a fictional zero-tax policy to publish a test drop. Nonzero candidates are calculation-only; actual tax treatment and provider parity require approval.</p><button disabled={busy} onClick={()=>void run("read")}>Check saved tax policy</button>{error&&<p role="alert">{error}</p>}
 {state&&<><p role="status">{state.publishReady?"Zero-tax sandbox approved for this snapshot":state.policy?"Calculation-only candidate saved":"No tax policy saved"}{state.locked?" · publication locked":""}</p><label>Mode<select disabled={locked} value={policy.mode} onChange={e=>{setTotals(null);setPolicy(e.target.value==="fictional_no_tax"?zero():{...zero(),mode:"configured",jurisdictionNote:"Unapproved calculation candidate"});}}><option value="fictional_no_tax">Fictional zero tax</option><option value="configured">Configured candidate</option></select></label>
 {policy.mode==="configured"&&<><label>Rate in basis points (825 = 8.25%)<input type="number" min="0" max="10000" step="1" disabled={locked} value={policy.rateBasisPoints} onChange={e=>setPolicy(p=>({...p,rateBasisPoints:Number(e.target.value)}))}/></label><label>Rounding<select disabled={locked} value={policy.rounding} onChange={e=>setPolicy(p=>({...p,rounding:e.target.value as Policy["rounding"]}))}><option value="order_half_up">Order total</option><option value="line_half_up">Each charge line</option></select></label>{kinds.map(k=><label className="ph-v2-check" key={k}><input type="checkbox" disabled={locked} checked={policy.taxable[k]} onChange={e=>setPolicy(p=>({...p,taxable:{...p.taxable,[k]:e.target.checked}}))}/>{labels[k]} taxable (candidate)</label>)}<label>Jurisdiction / review note<input disabled={locked} maxLength={200} value={policy.jurisdictionNote} onChange={e=>setPolicy(p=>({...p,jurisdictionNote:e.target.value}))}/></label></>}
 <button disabled={locked||!Number.isSafeInteger(policy.rateBasisPoints)||policy.rateBasisPoints<0||policy.rateBasisPoints>10000||!policy.jurisdictionNote.trim()} onClick={()=>void run("save")}>Save tax policy</button><button disabled={busy||!state.policy} onClick={()=>void run("preview")}>Calculate saved policy example</button>
 {totals&&<div><p>Illustrative bag · $9.99 potato + $1.50 topping + $0.50 container + $2.49 drink</p><p>Subtotal {dollars(totals.subtotalCents)} · Taxable {dollars(totals.taxableCents)} · Tax {dollars(totals.taxCents)} · Total <strong>{dollars(totals.totalCents)}</strong></p><p>Not a customer payment or tax determination.</p></div>}</>}
 </section>;
}

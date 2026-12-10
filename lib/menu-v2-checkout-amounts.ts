// Pure V2 checkout amount contract. Input must come from a server-stored rehearsal.
// No default tax rate, no public checkout, no provider calls.
import type {kitchenPreview} from "./menu-v2-kitchen";
import type {quoteBag} from "./menu-v2";
type Kitchen=ReturnType<typeof kitchenPreview>;
type Quote=ReturnType<typeof quoteBag>;
type ChargeKind="potato"|"topping"|"container"|"combo"|"side"|"drink";
export type Charge={id:string;kind:ChargeKind;key:string;label:string;cents:number};
export type TaxPolicy={id:string;revision:number;mode:"fictional_no_tax"|"configured";rateBasisPoints:number;rounding:"order_half_up"|"line_half_up";taxable:Record<string,boolean>};
const kinds=["potato","topping","container","combo","side","drink"] as const;
const max=100000000;
const integer=(v:unknown,min=0,upper=max):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=upper;
const fail=()=>{throw Error("PH_INVALID_V2_PAYMENT_QUOTE");};
const keyPattern=/^[a-z0-9][a-z0-9_-]{0,79}$/;
function amount(v:unknown){if(!integer(v))throw Error("PH_INVALID_V2_PAYMENT_QUOTE");return v;}
function sum(values:number[]){const n=values.reduce((s,v)=>s+amount(v),0);return amount(n);}
function validKey(v:unknown):v is string{return typeof v==="string"&&keyPattern.test(v);}
function validLabel(v:unknown):v is string{return typeof v==="string"&&v.trim().length>0&&v.length<=240;}
export function paymentCharges(quote:Quote,kitchen:Kitchen):Charge[]{
 if(kitchen.previewOnly!==true||!Array.isArray(quote.lines)||!Array.isArray(kitchen.tickets)||quote.lines.length!==kitchen.tickets.length||quote.lines.length<1||quote.lines.length>4||quote.jumboPotatoes!==quote.lines.length||kitchen.jumboPotatoes!==quote.jumboPotatoes||kitchen.subtotalCents!==quote.subtotalCents)fail();
 const rows:Charge[]=[];
 function add(id:string,kind:ChargeKind,key:string,label:string,cents:number){if(!validKey(key)||!validLabel(label)||!integer(cents)||rows.some(r=>r.id===id))fail();rows.push({id,kind,key,label,cents});}
 for(let i=0;i<quote.lines.length;i++){
  const q=quote.lines[i],k=kitchen.tickets[i],prefix="p"+(i+1)+":";
  if(k.number!==i+1||q.version!==kitchen.version||q.recipeKey!==k.recipeKey||q.baseCents!==k.baseCents||q.subtotalCents!==k.subtotalCents||q.containerCents!==k.containerCents||q.containers!==k.separateContainers||q.ingredients.length!==k.ingredients.length)fail();
  add(prefix+"base","potato",k.recipeKey,k.label,k.baseCents);
  for(let j=0;j<q.ingredients.length;j++){
   const a=q.ingredients[j],b=k.ingredients[j];
   if(a.ingredient!==b.key||a.chargeCents!==b.chargeCents||a.eighths*2!==b.sixteenths||a.side!==(b.placement==="container"))fail();
   if(a.chargeCents>0)add(prefix+"t"+j,"topping",b.key,b.label,b.chargeCents);
  }
  if(sum(q.ingredients.map(x=>x.chargeCents))!==q.toppingCents||q.ingredients.filter(x=>x.side).length!==q.containers)fail();
  if(q.containers>0)add(prefix+"container","container","separate_container","Separate topping containers",q.containerCents);
  else if(q.containerCents!==0)fail();
  if(q.combo){if(!k.combo||q.combo.drink!==k.combo.drinkKey||q.combo.dessert!==k.combo.dessertKey||q.comboCents!==k.combo.chargeCents)fail();add(prefix+"combo","combo","meal_combo","Meal combo",q.comboCents);}
  else if(k.combo||q.comboCents!==0)fail();
  if(sum(rows.filter(r=>r.id.startsWith(prefix)).map(r=>r.cents))!==q.subtotalCents)fail();
 }
 if(!Array.isArray(kitchen.sides)||!Array.isArray(kitchen.drinks))fail();
 if(Object.keys(quote.sideServings).length!==kitchen.sides.length||Object.keys(quote.beverages).length!==kitchen.drinks.length)fail();
 for(const s of kitchen.sides){
  if(!integer(s.count,1)||quote.sideServings[s.key]!==s.count||amount(s.unitCents)*s.count!==s.subtotalCents)fail();
  add("side:"+s.key,"side",s.key,s.label,s.subtotalCents);
 }
 for(const d of kitchen.drinks){
  const comboCount=kitchen.tickets.filter(t=>t.combo?.drinkKey===d.key).length;
  if(!integer(d.count,1)||!integer(d.standaloneCount)||d.comboCount!==comboCount||d.count!==d.standaloneCount+comboCount||quote.beverages[d.key]!==d.count)fail();
  if(d.standaloneCount>0)add("drink:"+d.key,"drink",d.key,d.label,d.standaloneSubtotalCents);
  else if(d.standaloneSubtotalCents!==0)fail();
 }
 if(sum(rows.filter(r=>r.kind==="side"||r.kind==="drink").map(r=>r.cents))!==quote.extrasCents||sum(rows.map(r=>r.cents))!==quote.subtotalCents)fail();
 if(kitchen.separateContainers!==quote.containers||sum(kitchen.tickets.map(t=>t.separateContainers))!==quote.containers||kitchen.tickets.filter(t=>t.combo).length!==quote.dessertServings||(kitchen.dessert?.count??0)!==quote.dessertServings)fail();
 return rows;
}
export function checkoutAmounts(quote:Quote,kitchen:Kitchen,policy:TaxPolicy){
 if(!policy||!validKey(policy.id)||!integer(policy.revision,1,2147483647)||!["fictional_no_tax","configured"].includes(policy.mode)||!integer(policy.rateBasisPoints,0,10000)||!["order_half_up","line_half_up"].includes(policy.rounding)||!policy.taxable||typeof policy.taxable!=="object"||Array.isArray(policy.taxable))throw Error("PH_V2_TAX_POLICY_REQUIRED");
 if(policy.mode==="fictional_no_tax"&&policy.rateBasisPoints!==0)throw Error("PH_V2_TAX_POLICY_REQUIRED");
 if(Object.entries(policy.taxable).some(([k,v])=>{const [kind,key,...rest]=k.split(":");return rest.length>0||!kinds.includes(kind as ChargeKind)||!validKey(key)||typeof v!=="boolean";}))throw Error("PH_V2_TAX_POLICY_REQUIRED");
 const charges=paymentCharges(quote,kitchen);
 const lines=charges.map(c=>{const key=c.kind+":"+c.key;if(!Object.hasOwn(policy.taxable,key))throw Error("PH_V2_TAX_POLICY_REQUIRED");return {...c,taxable:policy.taxable[key]};});
 const taxableCents=sum(lines.filter(l=>l.taxable).map(l=>l.cents));
 const round=(cents:number)=>Math.floor((cents*policy.rateBasisPoints+5000)/10000);
 const taxCents=policy.rounding==="order_half_up"?round(taxableCents):sum(lines.filter(l=>l.taxable).map(l=>round(l.cents)));
 const subtotalCents=quote.subtotalCents,totalCents=sum([subtotalCents,taxCents]);
 return {currency:"usd" as const,version:kitchen.version,policy:{id:policy.id,revision:policy.revision,mode:policy.mode,rateBasisPoints:policy.rateBasisPoints,rounding:policy.rounding},lines,taxableCents,subtotalCents,taxCents,totalCents};
}

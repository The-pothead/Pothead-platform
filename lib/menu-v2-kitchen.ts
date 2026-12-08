// Deterministic kitchen rehearsal generated from a server-validated quote and its frozen catalog.
// Counts and prepared weights are separate dimensions. No inventory balance is mutated.
import {quoteBag,recipe,topping} from "./menu-v2.ts";
import type {PotatoDraft,Extras,MenuCatalog,Availability} from "./menu-v2";
export type PreparedLine={key:string;label:string;sixteenths:number;placement:"potato"|"container";chargeCents:number};
type Preparation={key:string;label:string;onPotatoSixteenths:number;containerSixteenths:number;sideSixteenths:number;totalSixteenths:number};
const weight=(eighths:number)=>{const n=eighths*2;if(!Number.isSafeInteger(n)||n<0)throw Error("Invalid prepared weight");return n;};
export function kitchenPreview(potatoes:readonly PotatoDraft[],extras:Extras,a:Availability,c:MenuCatalog){
 const quote=quoteBag(potatoes,extras,a,c);
 const prepared=new Map<string,Preparation>();
 function accumulate(key:string,eighths:number,placement:"potato"|"container"|"side"){
  const label=topping(key,c)?.label;if(!label)throw Error("Unknown prepared ingredient");
  const row=prepared.get(key)??{key,label,onPotatoSixteenths:0,containerSixteenths:0,sideSixteenths:0,totalSixteenths:0};
  const n=weight(eighths);
  if(placement==="potato")row.onPotatoSixteenths+=n;else if(placement==="container")row.containerSixteenths+=n;else row.sideSixteenths+=n;
  row.totalSixteenths+=n;if(!Number.isSafeInteger(row.totalSixteenths))throw Error("Prepared weight exceeds range");
  prepared.set(key,row);
 }
 const tickets=quote.lines.map((line,index)=>{
  const d=potatoes[index],r=recipe(line.recipeKey,c)!;
  const ingredients:PreparedLine[]=line.ingredients.map(i=>{
   const placement=i.side?"container":"potato";accumulate(i.ingredient,i.eighths,placement);
   return {key:i.ingredient,label:topping(i.ingredient,c)!.label,sixteenths:weight(i.eighths),placement,chargeCents:i.chargeCents};
  });
  return {number:index+1,recipeKey:r.key,label:r.label,baseCents:line.baseCents,subtotalCents:line.subtotalCents,
   ingredients,modifiers:d.slots.map(s=>({slot:s.slot,ingredient:s.ingredient,label:topping(s.ingredient,c)!.label,portion:s.portion,side:s.side})),
   additions:d.addons.map(i=>({ingredient:i.ingredient,label:topping(i.ingredient,c)!.label,side:i.side})),
   separateContainers:line.containers,containerCents:line.containerCents,
   combo:line.combo?{drinkKey:line.combo.drink,drinkLabel:c.drinks.find(x=>x.key===line.combo!.drink)!.label,dessertKey:line.combo.dessert,dessertLabel:a.dessert!.label,chargeCents:line.comboCents}:null,
   notes:line.notes};
 });
 const sides=Object.entries(quote.sideServings).map(([key,count])=>{
  const s=c.sides.find(x=>x.key===key)!;
  if(s.ingredient)accumulate(s.ingredient,s.eighths*count,"side");
  return {key,label:s.label,size:s.size,count,unitCents:s.priceCents,subtotalCents:s.priceCents*count,ingredient:s.ingredient,preparedSixteenths:weight(s.eighths*count)};
 });
 const drinks=Object.entries(quote.beverages).map(([key,count])=>{
  const d=c.drinks.find(x=>x.key===key)!;const standaloneCount=extras.drinks[key]??0;
  return {key,label:d.label,size:d.size,count,standaloneCount,comboCount:count-standaloneCount,standaloneSubtotalCents:d.priceCents*standaloneCount};
 });
 // Reconcile independently categorized kitchen demand to the quote aggregate.
 for(const [key,n] of Object.entries(quote.demand))if(prepared.get(key)?.totalSixteenths!==weight(n))throw Error("Preparation totals mismatch");
 if(prepared.size!==Object.keys(quote.demand).length)throw Error("Preparation totals mismatch");
 return {version:c.version,tickets,sides,drinks,prepared:[...prepared.values()].sort((x,y)=>x.key.localeCompare(y.key)),
  jumboPotatoes:quote.jumboPotatoes,separateContainers:quote.containers,dessert:a.dessert&&quote.dessertServings?{key:a.dessert.key,label:a.dessert.label,count:quote.dessertServings}:null,
  subtotalCents:quote.subtotalCents,previewOnly:true as const};
}

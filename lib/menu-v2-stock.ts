// Translate only a server-generated kitchen rehearsal into reservation dimensions.
// No raw-to-prepared yield, unit conversion or unapproved packaging counts are inferred.
import type {kitchenPreview} from "./menu-v2-kitchen";
type Kitchen=ReturnType<typeof kitchenPreview>;
export function stockDemand(kitchen:Kitchen,slotId:string):Record<string,number>{
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(slotId))throw Error("Invalid pickup slot");
 const out:Record<string,number>=Object.create(null);
 function add(key:string,count:number){
  if(!Number.isSafeInteger(count)||count<0)throw Error("Invalid stock quantity");
  if(!count)return;
  const n=(out[key]??0)+count;if(!Number.isSafeInteger(n)||n>100000000)throw Error("Stock quantity exceeds range");out[key]=n;
 }
 add("potato",kitchen.jumboPotatoes);add("slot:"+slotId,kitchen.jumboPotatoes);
 for(const ticket of kitchen.tickets)add("recipe:"+ticket.recipeKey,1);
 for(const row of kitchen.prepared)add("ingredient:"+row.key,row.totalSixteenths);
 for(const side of kitchen.sides)if(side.ingredient===null)add("side:"+side.key,side.count);
 for(const drink of kitchen.drinks)add("drink:"+drink.key,drink.count);
 if(kitchen.dessert)add("dessert",kitchen.dessert.count);
 add("container",kitchen.separateContainers);
 return out;
}

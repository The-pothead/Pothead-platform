// Browser-session presentation only. Never store contact details, payment URLs, reservation IDs,
// access capabilities, or free-text notes. Server checkout remains authoritative.
import {quoteBag,type PotatoDraft,type Extras,type Availability,type MenuCatalog} from "./menu-v2.ts";
import {parseMenuV2QuoteRequest} from "./menu-v2-quote-request.ts";
import type {CustomerStockHints} from "./customer-checkout-ui";

const versionPattern=/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):[1-9][0-9]{0,9}$/;
export function customerBagKey(version:string){const m=versionPattern.exec(version);return m?"pothead:v2:bag:"+m[1]:null;}
export type SavedCustomerBag={potatoes:PotatoDraft[];extras:Extras};
export function encodeCustomerBag(version:string,bag:readonly PotatoDraft[],extras:Extras):string|null{
 const m=versionPattern.exec(version);
 if(!m||!bag.length||bag.some(p=>p.notes!==""))return null;
 try{
  const parsed=parseMenuV2QuoteRequest({dropId:m[1],version,potatoes:bag,extras});
  const raw=JSON.stringify(parsed);return raw.length<=24576?raw:null;
 }catch{return null;}
}
export function restoreCustomerBag(raw:string,version:string,available:Availability,catalog:MenuCatalog,stock:CustomerStockHints):SavedCustomerBag|null{
 if(raw.length>24576||version!==catalog.version)return null;
 try{
  const p=parseMenuV2QuoteRequest(JSON.parse(raw));
  if(p.version!==version||p.potatoes.some(d=>d.notes!=="")||!stock.potatoAvailable)return null;
  const q=quoteBag(p.potatoes,p.extras,available,catalog);
  if(p.potatoes.some(d=>stock.soldOutRecipes.includes(d.recipeKey))||
   Object.keys(q.demand).some(k=>stock.soldOutToppings.includes(k))||
   Object.keys(q.beverages).some(k=>stock.soldOutDrinks.includes(k))||
   Object.keys(q.sideServings).some(k=>stock.soldOutSides.includes(k))||
   q.dessertServings>0&&!stock.dessertAvailable||q.containers>0&&!stock.containersAvailable)return null;
  return {potatoes:p.potatoes,extras:p.extras};
 }catch{return null;}
}

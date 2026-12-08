export const RULES = Object.freeze({pilotCapacity:25,dropCapacity:40,intervalMinutes:20,maxPotatoes:4});
export const MENU = [
  {id:"po-taco",name:"The Po-Taco"},
  {id:"classic",name:"The Classic"},
  {id:"pot-of-gold",name:"The Pot of Gold"},
  {id:"pothead",name:"The Pothead"},
  {id:"hangover",name:"The Hangover"},
  {id:"hotbox",name:"The Hotbox"},
] as const;
export const DEMO_DROPS = [{id:"pilot",label:"Pilot · 25 potatoes",capacity:RULES.pilotCapacity},{id:"regular",label:"Regular · 40 potatoes",capacity:RULES.dropCapacity}] as const;
export const DEMO_SLOTS = [
  {id:"s1",label:"5:00–5:20 PM"},{id:"s2",label:"5:20–5:40 PM"},{id:"s3",label:"5:40–6:00 PM"},{id:"s4",label:"6:00–6:20 PM"},{id:"s5",label:"6:20–6:40 PM"},
] as const;
export type MenuId = typeof MENU[number]["id"];
export type Line = {dropId:string;menuId:MenuId;quantity:number};
type Failure = {ok:false;reason:string};
const fail = (reason:string):Failure => ({ok:false,reason});
function isRecord(value:unknown):value is Record<string,unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function exactKeys(value:Record<string,unknown>, keys:readonly string[]):boolean {
  return Object.keys(value).length===keys.length && keys.every(key=>Object.prototype.hasOwnProperty.call(value,key));
}
export function validateCart(lines:unknown):{ok:true;quantity:number}|Failure {
  if(!Array.isArray(lines)||lines.length===0)return fail("Choose at least one potato.");
  if(lines.length>RULES.maxPotatoes)return fail("Four potatoes maximum per order.");
  if(!isRecord(lines[0]))return fail("Invalid menu selection.");
  const drop=lines[0].dropId;
  if(typeof drop!=="string"||!drop.trim())return fail("One drop per checkout.");
  const seen=new Set<string>();let total=0;
  for(const line of lines){
    if(!isRecord(line)||!exactKeys(line,["dropId","menuId","quantity"]))return fail("Invalid menu selection.");
    if(line.dropId!==drop)return fail("One drop per checkout.");
    if(typeof line.menuId!=="string"||!MENU.some(item=>item.id===line.menuId)||seen.has(line.menuId))return fail("Invalid menu selection.");
    if(typeof line.quantity!=="number"||!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>RULES.maxPotatoes)return fail("Invalid quantity.");
    seen.add(line.menuId); total+=line.quantity;
  }
  if(total>RULES.maxPotatoes)return fail("Four potatoes maximum per order.");
  return {ok:true,quantity:total};
}
export function validateDemoReview(input:unknown):{ok:true;quantity:number;dropId:string;slotId:string}|Failure {
  if(!isRecord(input)||!exactKeys(input,["dropId","slotId","lines"]))return fail("Invalid sample bag.");
  if(typeof input.dropId!=="string"||!DEMO_DROPS.some(d=>d.id===input.dropId))return fail("Choose a sample drop.");
  if(typeof input.slotId!=="string"||!DEMO_SLOTS.some(s=>s.id===input.slotId))return fail("Choose a sample pickup interval.");
  const cart=validateCart(input.lines);
  if(!cart.ok)return cart;
  if(!Array.isArray(input.lines)||input.lines.some(line=>!isRecord(line)||line.dropId!==input.dropId))return fail("One drop per checkout.");
  return {...cart,dropId:input.dropId,slotId:input.slotId};
}

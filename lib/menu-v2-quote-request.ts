// Strict boundary for nontransactional V2 quote requests. Never accept a client price.
import {quoteBag} from "./menu-v2.ts";
import type {PotatoDraft,Portion,Slot,AddOn,Extras} from "./menu-v2";
import type {SnapshotMenu} from "./menu-v2-snapshot";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const keyPattern=/^[a-z0-9][a-z0-9_-]{0,79}$/;
const portions:readonly Portion[]=["none","light","regular","extra"];
const bad=()=>{throw Error("PH_INVALID_MENU_V2_QUOTE");};
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error("PH_INVALID_MENU_V2_QUOTE");return v as Record<string,unknown>;}
function exact(v:unknown,keys:readonly string[]){const o=object(v);if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))bad();return o;}
function key(v:unknown):string{if(typeof v!=="string"||!keyPattern.test(v)||["constructor","prototype"].includes(v))throw Error("PH_INVALID_MENU_V2_QUOTE");return v;}
function bool(v:unknown):boolean{if(typeof v!=="boolean")throw Error("PH_INVALID_MENU_V2_QUOTE");return v;}
function array(v:unknown,min:number,max:number):unknown[]{if(!Array.isArray(v)||v.length<min||v.length>max)throw Error("PH_INVALID_MENU_V2_QUOTE");return v;}
function counts(v:unknown):Record<string,number>{const o=object(v);if(Object.keys(o).length>64)bad();const out:Record<string,number>=Object.create(null);for(const [k,n] of Object.entries(o)){if(typeof n!=="number"||!Number.isSafeInteger(n)||n<0||n>100000)throw Error("PH_INVALID_MENU_V2_QUOTE");out[key(k)]=n;}return out;}
export type MenuV2QuoteRequest={dropId:string;version:string;potatoes:PotatoDraft[];extras:Extras};
export function parseMenuV2QuoteRequest(v:unknown):MenuV2QuoteRequest{
 const p=exact(v,["dropId","version","potatoes","extras"]);
 if(typeof p.dropId!=="string"||!uuid.test(p.dropId)||typeof p.version!=="string"||!p.version.startsWith(p.dropId+":")||!/^\d{1,10}$/.test(p.version.slice(37))||Number(p.version.slice(37))<1)throw Error("PH_INVALID_MENU_V2_QUOTE");
 const potatoes=array(p.potatoes,1,4).map((v):PotatoDraft=>{
  const d=exact(v,["recipeKey","slots","addons","comboDrink","notes"]);
  const slots=array(d.slots,1,27).map((v):Slot=>{const s=exact(v,["slot","ingredient","portion","side"]);if(!portions.includes(s.portion as Portion))bad();return {slot:key(s.slot),ingredient:key(s.ingredient),portion:s.portion as Portion,side:bool(s.side)};});
  const addons=array(d.addons,0,27).map((v):AddOn=>{const a=exact(v,["ingredient","side"]);return {ingredient:key(a.ingredient),side:bool(a.side)};});
  if(typeof d.notes!=="string"||d.notes.length>500||Array.from(d.notes).some(ch=>{const n=ch.charCodeAt(0);return n<32&&n!==9&&n!==10&&n!==13;}))throw Error("PH_INVALID_MENU_V2_QUOTE");
  return {recipeKey:key(d.recipeKey),slots,addons,comboDrink:d.comboDrink===null?null:key(d.comboDrink),notes:d.notes};
 });
 const e=exact(p.extras,["sides","drinks"]);
 return {dropId:p.dropId,version:p.version,potatoes,extras:{sides:counts(e.sides),drinks:counts(e.drinks)}};
}
export function authoritativePreviewQuote(request:MenuV2QuoteRequest,menu:SnapshotMenu){
 if(menu.catalog.version!==request.version||!menu.catalog.version.startsWith(request.dropId+":"))throw Error("PH_STALE_MENU_V2");
 return quoteBag(request.potatoes,request.extras,menu.availability,menu.catalog);
}

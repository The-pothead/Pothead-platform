// Read-only public presentation, strictly separate from checkout authorization.
export type DiscoveryExperiment={key:string;number:number;label:string;description:string;priceCents:number;soldOut:boolean};
export type DiscoveryDrop={id:string;label:string;location:string;pickupStart:string;pickupEnd:string;salesClose:string;state:"open"|"sold_out"|"no_pickup";experiments:DiscoveryExperiment[]};
export type Discovery={state:"disabled"|"unavailable"|"ready";drops:DiscoveryDrop[]};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const str=(v:unknown,max:number,empty=false):v is string=>typeof v==="string"&&v.length<=max&&(empty||!!v.trim());
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const date=(v:unknown):v is string=>typeof v==="string"&&v.length<=64&&Number.isFinite(Date.parse(v));
function bad():never{throw Error("PH_INVALID_DISCOVERY");}
export function readDiscovery(v:unknown):DiscoveryDrop[]{
 if(!obj(v)||!exact(v,["previewOnly","drops"])||v.previewOnly!==true||!Array.isArray(v.drops)||v.drops.length>12)return bad();
 const ids=new Set<string>();
 return v.drops.map(d=>{
  if(!obj(d)||!exact(d,["id","label","location","pickupStart","pickupEnd","salesClose","state","experiments"])||typeof d.id!=="string"||!uuid.test(d.id)||ids.has(d.id)||!str(d.label,120)||!str(d.location,120)||!date(d.pickupStart)||!date(d.pickupEnd)||!date(d.salesClose)||Date.parse(d.pickupEnd)<=Date.parse(d.pickupStart)||Date.parse(d.salesClose)>Date.parse(d.pickupEnd)||!["open","sold_out","no_pickup"].includes(String(d.state))||!Array.isArray(d.experiments)||d.experiments.length>100)return bad();
  ids.add(d.id);const numbers=new Set<number>(),keys=new Set<string>();
  for(const e of d.experiments){if(!obj(e)||!exact(e,["key","number","label","description","priceCents","soldOut"])||typeof e.key!=="string"||!/^[a-z0-9_][a-z0-9_-]{0,79}$/.test(e.key)||keys.has(e.key)||!integer(e.number,1,9999)||numbers.has(e.number)||!str(e.label,120)||!str(e.description,2000,true)||!integer(e.priceCents,0,100000)||typeof e.soldOut!=="boolean"||d.state==="sold_out"&&!e.soldOut)return bad();keys.add(e.key);numbers.add(e.number);}
  return d as DiscoveryDrop;
 });
}
export const dropMenuHref=(id:string,lab=false)=>"/menu?customer=1&drop="+encodeURIComponent(id)+(lab?"#lab-menu-heading":"");

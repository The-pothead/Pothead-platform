// Convert a trusted, owner-authorized immutable SQL snapshot to a minimal customer menu.
// No supplier references, inventory SKUs, owner identities or mutable draft data cross this boundary.
import type {MenuCatalog,Availability,Recipe,Topping,Side,Drink,Category} from "./menu-v2";
// Metadata is display-only and comes exclusively from the frozen selected recipe revision.
export type SnapshotMenu={catalog:MenuCatalog;availability:Availability;label:string};
type RawEntry={revision:number;payload:Record<string,unknown>};
type RawSnapshot={drop_id:string;revision:number;catalog:Record<string,RawEntry>;selection:{recipes:Record<string,number|null>;toppings:string[];sides:string[];drinks:string[];omissions:Record<string,string[]>;dessertRevision:number|null};dessert:{revision:number;payload:Record<string,unknown>}|null};
const integer=(n:unknown,min=0):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=min;
const str=(v:unknown):string=>{if(typeof v!=="string"||!v.trim())throw Error("Invalid snapshot label");return v;};
const int=(v:unknown,min=0):number=>{if(!integer(v,min))throw Error("Invalid snapshot quantity");return v;};
const optionalLimit=(v:unknown)=>v===null?null:int(v);
const categories=["Protein","Cheese/dairy","Specialty","Produce","Sauce"] as const;
export function snapshotMenu(raw:unknown,drop:{id:string;label:string;capacity:number}):SnapshotMenu{
 const s=raw as RawSnapshot;
 if(!s||s.drop_id!==drop.id||!integer(s.revision,1)||!s.catalog||!s.selection||!integer(drop.capacity,1))throw Error("No saved drop menu");
 const sel=s.selection;
 const entry=(kind:string,key:string,enabled=true)=>{const id=kind+":"+key;if(!Object.hasOwn(s.catalog,id))throw Error("Missing snapshot entry");const r=s.catalog[id];if(!integer(r.revision,1)||!r.payload||(enabled&&r.payload.enabled!==true))throw Error("Unavailable snapshot entry");return r.payload;};
 const selected=(a:unknown):string[]=>{if(!Array.isArray(a)||a.some(k=>typeof k!=="string")||new Set(a).size!==a.length)throw Error("Invalid snapshot selection");return a;};
 const ingredientKeys=selected(sel.toppings),sideKeys=selected(sel.sides),drinkKeys=selected(sel.drinks);
 // Keep unavailable default butter metadata only for substitution validation; availability still rejects it.
 const toppingKeys=[...new Set([...ingredientKeys,...(ingredientKeys.includes("garlic_butter")?["butter"]:[])])];
 const toppings:Topping[]=toppingKeys.map(key=>{const p=entry("topping",key,ingredientKeys.includes(key));if(!categories.includes(p.category as Category))throw Error("Invalid topping category");return {key,label:str(p.label),category:p.category as Category,addEighths:int(p.addEighths,1),priceCents:int(p.priceCents)};});
 const itemLimits=Object.fromEntries(Object.entries(sel.recipes).map(([key,n])=>[key,n===null?null:int(n,1)]));
 const recipes:Recipe[]=Object.keys(itemLimits).map(key=>{const p=entry("recipe",key);if(!p.slots||typeof p.slots!=="object"||Array.isArray(p.slots))throw Error("Invalid recipe");const omitted=selected(sel.omissions[key]??[]);const slots=Object.fromEntries(Object.entries(p.slots).filter(([k])=>!omitted.includes(k)).map(([k,v])=>{if(!ingredientKeys.includes(k)&&!(k==="butter"&&ingredientKeys.includes("garlic_butter")))throw Error("Missing required topping");return [k,int(v,1)];}));if(!Object.hasOwn(slots,"butter"))throw Error("Missing butter");const base={key,label:str(p.label),priceCents:int(p.priceCents),slots};if(!Object.hasOwn(p,"experimentNumber"))return base;if(!integer(p.experimentNumber,1)||p.experimentNumber>9999||typeof p.description!=="string"||p.description.length>2000)throw Error("Invalid experiment metadata");return {...base,experimentNumber:p.experimentNumber,description:p.description};});
 const sides:Side[]=sideKeys.map(key=>{const p=entry("side",key);const ingredient=p.ingredient===null?null:str(p.ingredient);if(ingredient&&!ingredientKeys.includes(ingredient))throw Error("Missing side ingredient");return {key,label:str(p.label),size:str(p.size),priceCents:int(p.priceCents),ingredient,eighths:int(p.eighths)};});
 const drinks:Drink[]=drinkKeys.map(key=>{const p=entry("drink",key);if(typeof p.combo!=="boolean")throw Error("Invalid drink");return {key,label:str(p.label),size:str(p.size),priceCents:int(p.priceCents),combo:p.combo};});
 const p=entry("policy","default",false);let dessert:Availability["dessert"]=null;
 if(s.dessert&&sel.dessertRevision===s.dessert.revision){const d=s.dessert.payload;if(d.allergensVerified===true&&integer(d.servings,1)&&typeof d.dessertName==="string"&&d.dessertName.trim()&&typeof d.servingSize==="string"&&d.servingSize.trim())dessert={key:drop.id+":"+s.dessert.revision,label:d.dessertName,servings:d.servings};}
 return {label:str(drop.label),catalog:{recipes,toppings,sides,drinks,comboCents:int(p.comboCents),containerCents:int(p.containerCents),paidLimit:int(p.paidLimit),waterLimit:optionalLimit(p.waterLimit),sideLimit:optionalLimit(p.sideLimit),drinkLimit:optionalLimit(p.drinkLimit),version:drop.id+":"+s.revision},availability:{menuKeys:recipes.map(r=>r.key),ingredientKeys,sideKeys,drinkKeys,itemLimits,dropCapacity:drop.capacity,dessert}};
}

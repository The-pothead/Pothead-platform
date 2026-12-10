import {CHARACTER_BY_ID,type CharacterId} from "./characters.ts";
export const PLACEMENTS=["homepage","secret_stash","appreciation","drop_announcement","dessert"] as const;
export type Placement=typeof PLACEMENTS[number];
export type BrandStatus="draft"|"published"|"archived";
export type ProfileFields={name:string;phrase:string;personality:string;story:string};
export type PromotionFields={title:string;body:string;character:CharacterId;placement:Placement};
export type BrandPayload=ProfileFields|PromotionFields;
export type BrandKind="profile"|"promotion";
export type BrandRecord={kind:BrandKind;key:string;revision:number;status:BrandStatus;payload:BrandPayload;starts_at:string|null;ends_at:string|null;drop_id:string|null;display_order:number};
export type PublicBrandRecord={kind:BrandKind;key:string;revision:number;payload:BrandPayload;displayOrder:number};
export const PLACEMENT_LABELS:Record<Placement,string>={homepage:"Homepage feature",secret_stash:"Secret Stash",appreciation:"Customer appreciation",drop_announcement:"Drop announcement",dessert:"Dessert announcement"};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const keyPattern=/^[a-z0-9][a-z0-9_-]{0,79}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
const int=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(b:Record<string,unknown>,keys:string[])=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
export function isCharacterId(v:unknown):v is CharacterId{return typeof v==="string"&&Object.hasOwn(CHARACTER_BY_ID,v);}
export function profileDefaults(id:CharacterId):ProfileFields{const {name,phrase,personality,story}=CHARACTER_BY_ID[id];return {name,phrase,personality,story};}
export function charactersForPlacement(p:Placement):CharacterId[]{switch(p){case "secret_stash":return ["spudnik"];case "appreciation":return ["sunny-sprout"];case "drop_announcement":return ["bud","buck-russet"];case "dessert":return ["betty-baker"];default:return Object.keys(CHARACTER_BY_ID) as CharacterId[];}}
export function validBrandPayload(kind:unknown,key:unknown,p:unknown):p is BrandPayload{
 if(typeof key!=="string"||!keyPattern.test(key)||!obj(p))return false;
 if(kind==="profile")return isCharacterId(key)&&exact(p,["name","phrase","personality","story"])&&text(p.name,80)&&text(p.phrase,160)&&text(p.personality,240)&&text(p.story,480);
 if(kind!=="promotion"||!exact(p,["title","body","character","placement"])||!text(p.title,100)||!text(p.body,480)||!isCharacterId(p.character)||!PLACEMENTS.includes(p.placement as Placement))return false;
 return charactersForPlacement(p.placement as Placement).includes(p.character);
}
const date=(v:unknown):v is string|null=>v===null||typeof v==="string"&&v.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
export type BrandCommand={action:"read"}|{action:"save";request:string;kind:BrandKind;key:string;expected:number;status:BrandStatus;payload:BrandPayload;starts:string|null;ends:string|null;drop:string|null;order:number};
export function parseBrandCommand(v:unknown):BrandCommand{
 if(!obj(v))throw Error("PH_INVALID_BRAND_CONTENT");
 if(v.action==="read"&&exact(v,["action"]))return {action:"read"};
 if(v.action!=="save"||!exact(v,["action","request","kind","key","expected","status","payload","starts","ends","drop","order"])||typeof v.request!=="string"||!uuid.test(v.request)||!int(v.expected,0,2147483646)||!["draft","published","archived"].includes(String(v.status))||!validBrandPayload(v.kind,v.key,v.payload)||!date(v.starts)||!date(v.ends)||v.starts!==null&&v.ends!==null&&Date.parse(v.ends)<=Date.parse(v.starts)||v.drop!==null&&(typeof v.drop!=="string"||!uuid.test(v.drop))||!int(v.order,0,1000)||v.kind==="profile"&&(v.starts!==null||v.ends!==null||v.drop!==null||v.order!==0))throw Error("PH_INVALID_BRAND_CONTENT");
 return v as BrandCommand;
}
export function readPublicBrand(v:unknown):PublicBrandRecord[]{
 if(!obj(v)||v.previewOnly!==true||!Array.isArray(v.records)||v.records.length>107)throw Error("PH_INVALID_BRAND_CONTENT");
 const result:PublicBrandRecord[]=[];const seen=new Set<string>();
 for(const r of v.records){if(!obj(r)||!exact(r,["kind","key","revision","payload","displayOrder"])||!validBrandPayload(r.kind,r.key,r.payload)||!int(r.revision,1,2147483647)||!int(r.displayOrder,0,1000)||seen.has(r.kind+":"+r.key))throw Error("PH_INVALID_BRAND_CONTENT");seen.add(r.kind+":"+r.key);result.push(r as PublicBrandRecord);}
 return result.sort((a,b)=>a.displayOrder-b.displayOrder||a.key.localeCompare(b.key));
}
export function readOwnerBrand(v:unknown):BrandRecord[]{
 if(!obj(v)||v.previewOnly!==true||!Array.isArray(v.records)||v.records.length>107)throw Error("PH_INVALID_BRAND_CONTENT");
 return v.records.map(r=>{if(!obj(r)||!int(r.revision,1,2147483647))throw Error("PH_INVALID_BRAND_CONTENT");parseBrandCommand({action:"save",request:"00000000-0000-4000-8000-000000000001",kind:r.kind,key:r.key,expected:r.revision-1,status:r.status,payload:r.payload,starts:r.starts_at,ends:r.ends_at,drop:r.drop_id,order:r.display_order});return r as BrandRecord;});
}
export function publishedProfile(records:PublicBrandRecord[],id:CharacterId):ProfileFields{return records.find(r=>r.kind==="profile"&&r.key===id)?.payload as ProfileFields|undefined??profileDefaults(id);}
export function promotionsAt(records:PublicBrandRecord[],placement:Placement){return records.filter(r=>r.kind==="promotion"&&(r.payload as PromotionFields).placement===placement).map(r=>({key:r.key,...r.payload as PromotionFields}));}

export function campaignKey(title:string,request:string,manual=""){
 const clean=(v:string)=>v.toLowerCase().trim().replace(/[^a-z0-9_-]+/g,"-").replace(/^[^a-z0-9]+/,"").replace(/[-_]+$/,"");
 const custom=clean(manual).slice(0,80);
 return custom||((clean(title).slice(0,60)||"campaign")+"-"+request.slice(0,8));
}
export function brandEditorError(kind:BrandKind,payload:BrandPayload,starts:string|null,ends:string|null,order:number):string|null{
 if(kind==="promotion"){const p=payload as PromotionFields;if(!p.title.trim())return "Enter a campaign title.";if(!p.body.trim())return "Enter a campaign message.";if(!PLACEMENTS.includes(p.placement)||!charactersForPlacement(p.placement).includes(p.character))return "Choose a character allowed for this placement.";}
 else{const p=payload as ProfileFields;for(const [label,value] of [["display name",p.name],["signature phrase",p.phrase],["personality",p.personality],["character story",p.story]])if(!value.trim())return "Enter the "+label+".";}
 if(starts&&ends&&Date.parse(ends)<=Date.parse(starts))return "End time must be after start time.";
 if(!Number.isSafeInteger(order)||order<0||order>1000)return "Display order must be a whole number from 0 to 1000.";
 return null;
}

// A reserved homepage campaign uses the existing publication and revision workflow.
// It is not a regular inline campaign. Archived/unpublished content falls back to the greeting.
export const BUD_WELCOME_KEY="bud-welcome";
export const defaultBudWelcome=():PromotionFields=>({title:"Well, hey there, spud!",body:"Welcome to The Pothead. Get baked, get loaded, and find yourself a new favorite potato.",character:"bud",placement:"homepage"});
export function isBudWelcome(key:string,payload:BrandPayload):boolean{return key===BUD_WELCOME_KEY&&"placement" in payload&&payload.placement==="homepage"&&payload.character==="bud";}
export function publishedBudWelcome(records:PublicBrandRecord[]){
 const record=records.find(r=>r.kind==="promotion"&&isBudWelcome(r.key,r.payload));
 const payload=record?record.payload as PromotionFields:defaultBudWelcome();
 return {title:payload.title,body:payload.body,revision:record?.revision??0};
}

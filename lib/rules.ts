export const RULES = Object.freeze({pilotCapacity:25,dropCapacity:40,intervalMinutes:20,maxPotatoes:4});
export const MENU = [
{id:"po-taco",name:"The Po-Taco"},
{id:"classic",name:"The Classic"},
{id:"pot-of-gold",name:"The Pot of Gold"},
{id:"pothead",name:"The Pothead"},
{id:"hangover",name:"The Hangover"},
{id:"hotbox",name:"The Hotbox"}] as const;
export type MenuId = typeof MENU[number]["id"];
export type Line = {dropId:string;menuId:MenuId;quantity:number};
export function validateCart(lines:readonly Line[]):{ok:true;quantity:number}|{ok:false;reason:string}{
 if(!Array.isArray(lines)||lines.length===0)return {ok:false,reason:"Choose at least one potato."};
 const drop=lines[0]?.dropId; const seen=new Set<string>();let total=0;
 for(const line of lines){
 if(!line||typeof line.dropId!=="string"||!drop||!drop.trim()||line.dropId!==drop)return {ok:false,reason:"One drop per checkout."};
 if(!MENU.some(item=>item.id===line.menuId)||seen.has(line.menuId))return {ok:false,reason:"Invalid menu selection."};
 if(!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>RULES.maxPotatoes)return {ok:false,reason:"Invalid quantity."};
 seen.add(line.menuId); total+=line.quantity;
 }
 if(total>RULES.maxPotatoes)return {ok:false,reason:"Four potatoes maximum per order."};
 return {ok:true,quantity:total};
}

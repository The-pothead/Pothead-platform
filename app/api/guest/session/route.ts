import {randomBytes} from "node:crypto";
import {guestCheckoutAccess,allowGuestCode} from "../../../../lib/permanent-checkout";
import {sameOrigin} from "../../../../lib/owner-auth";
import {boundedRaw,paidGuestWorker,issueBrowserCheckout} from "../../../../lib/commerce-transport";
import {readGuestCookie,validGuestCode,guestCookie,sessionTag} from "../../../../lib/browser-checkout";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(b:unknown,status=200,code?:string)=>Response.json(b,{status,headers:{"Cache-Control":"no-store",...(code?{"Set-Cookie":guestCookie(code)}:{})}});
export async function POST(req:Request){
 const access=await guestCheckoutAccess(req);
 if(!access)return reply({ok:false,code:"PH_CHECKOUT_DISABLED"},503);
 const {cfg,c,permanent}=access;
 if(!sameOrigin(cfg,req))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,512);if(!raw)return reply({ok:false},400);
 let issued:string|undefined,current:string|null=null;
 try{
  const b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!b||!["start","resume","new"].includes(b.action)||Object.keys(b).some(k=>!["action","legacy"].includes(k))||(Object.hasOwn(b,"legacy")&&!validGuestCode(b.legacy)))return reply({ok:false},400);
  if(permanent&&Object.hasOwn(b,"legacy"))return reply({ok:false,code:"PH_INVALID_PASS"},403);
  current=readGuestCookie(req)??(validGuestCode(b.legacy)?b.legacy:null);
  if(current&&!await allowGuestCode(c.key,current,permanent))return reply({ok:false,code:"PH_INVALID_PASS"},403);
  let code=current;
  if(b.action==="new"&&(!current||req.headers.get("x-pothead-session")!==sessionTag(current)))return reply({ok:false,code:"PH_INVALID_PASS"},409);
  if(b.action==="new"||(!current&&b.action==="start")){
   code=randomBytes(32).toString("hex");
   await issueBrowserCheckout(c.key,code,b.action==="new"?current:null,fetch,permanent);
   issued=code;
  }
  if(!code)return reply({ok:true,result:null});
  const result=await paidGuestWorker(c.key,code,"catalog");
  return reply({ok:true,result,sessionTag:sessionTag(code)},200,code);
 }catch(e){
  const allowed=["PH_INVALID_PASS","PH_CHECKOUT_DISABLED","PH_PASS_LIMIT","PH_EXISTING_ORDER","PH_EXISTING_SESSION"];
  return reply({ok:false,code:e instanceof Error&&allowed.includes(e.message)?e.message:"PH_GUEST_CHECKOUT_UNAVAILABLE",...(issued||current?{sessionTag:sessionTag((issued||current)!)}:{})},409,issued);
 }
}

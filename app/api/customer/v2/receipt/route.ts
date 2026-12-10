import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {CHECKOUT_COOKIE,checkoutSameOrigin} from "../../../../../lib/customer-checkout-session";
import {customerCheckoutConfig} from "../../../../../lib/customer-checkout-transport";
import {boundedRaw} from "../../../../../lib/commerce-transport";
import {RECEIPT_COOKIE,deriveReceiptCapability,receiptAccess,receiptCookieAttributes,receiptProof} from "../../../../../lib/customer-receipt-access";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerCheckoutConfig();if(!c)return reply({ok:false,code:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE"},503);
 if(!checkoutSameOrigin(req,c.origin))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,2048);if(!raw)return reply({ok:false},400);
 let b;try{b=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return reply({ok:false},400);}
 if(!b||typeof b!=="object"||Array.isArray(b))return reply({ok:false},400);
 const jar=await cookies();
 let value:unknown,checkout:unknown;
 if(b.action==="issue"&&Object.keys(b).length===2&&typeof b.id==="string"){
  checkout=jar.get(CHECKOUT_COOKIE)?.value;
  try{value=deriveReceiptCapability(checkout,b.id).value;}catch{return reply({ok:false,code:"PH_RECEIPT_ACCESS_REQUIRED"},401);}
 }else if(b.action==="redeem"&&Object.keys(b).length===2&&typeof b.code==="string"){value=b.code;}
 else if((b.action==="read"||b.action==="reveal")&&Object.keys(b).length===1){value=jar.get(RECEIPT_COOKIE)?.value;}
 else return reply({ok:false},400);
 if(!receiptProof(value))return reply({ok:false,code:"PH_RECEIPT_ACCESS_REQUIRED"},401);
 try{
  const r=await receiptAccess(c.key,value,checkout);
  const attrs=receiptCookieAttributes(Math.floor(Date.now()/1000),r.expiresAt);
  const response=reply({ok:true,previewOnly:true,result:{...r,...(b.action==="reveal"?{code:value}:{})}});
  if(b.action==="issue"||b.action==="redeem")response.cookies.set(RECEIPT_COOKIE,value as string,attrs);
  return response;
 }catch(e){const denied=e instanceof Error&&e.message==="PH_RECEIPT_ACCESS_REQUIRED";return reply({ok:false,code:denied?"PH_RECEIPT_ACCESS_REQUIRED":"PH_CUSTOMER_CHECKOUT_UNAVAILABLE"},denied?401:503);}
}

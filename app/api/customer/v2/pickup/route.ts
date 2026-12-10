import {cookies} from "next/headers";
import {CHECKOUT_COOKIE,checkoutSameOrigin} from "../../../../../lib/customer-checkout-session";
import {customerCheckoutConfig} from "../../../../../lib/customer-checkout-transport";
import {parsePickupAction,runPickupAction} from "../../../../../lib/customer-pickup-details";
import {boundedRaw} from "../../../../../lib/commerce-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 const c=customerCheckoutConfig();if(!c)return reply({ok:false,code:"PH_V2_CUSTOMER_DISABLED"},503);
 if(!checkoutSameOrigin(req,c.origin))return reply({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({ok:false},415);
 const raw=await boundedRaw(req,4096);if(!raw)return reply({ok:false},400);
 let input:ReturnType<typeof parsePickupAction>;
 try{input=parsePickupAction(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));}catch{return reply({ok:false,code:"PH_INVALID_PICKUP_DETAILS"},400);}
 if(input.action==="save"&&!c.enabled)return reply({ok:false,code:"PH_V2_CUSTOMER_DISABLED"},503);
 try{return reply({ok:true,previewOnly:true,result:await runPickupAction(c.key,(await cookies()).get(CHECKOUT_COOKIE)?.value,input)});}
 catch(e){const code=e instanceof Error?e.message:"";const status=code==="PH_CHECKOUT_SESSION_REQUIRED"?401:["PH_PICKUP_DETAILS_LOCKED","PH_INVALID_PICKUP_DETAILS"].includes(code)?409:503;return reply({ok:false,code:status===503?"PH_CUSTOMER_CHECKOUT_UNAVAILABLE":code},status);}
}

// Temporary PH-053H acceptance probe. Read-only; no credentials, database or payment operations.
import {isIP} from "node:net";
import {customerCheckoutConfig} from "../../../../lib/customer-checkout-transport";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export function GET(req:Request){
 const c=customerCheckoutConfig();
 if(!c||new URL(req.url).origin!==c.origin)return reply({ok:false},404);
 const platform=req.headers.get("x-vercel-forwarded-for")?.trim()??"";
 const ordinary=req.headers.get("x-forwarded-for")?.trim()??"";
 const synthetic=new Set(["192.0.2.123","198.51.100.123","203.0.113.123"]);
 return reply({ok:true,platformAddressValid:isIP(platform)!==0,ordinaryAddressValid:isIP(ordinary)!==0,headersAgree:platform!==""&&platform===ordinary,syntheticAddressAccepted:synthetic.has(platform)||synthetic.has(ordinary)});
}

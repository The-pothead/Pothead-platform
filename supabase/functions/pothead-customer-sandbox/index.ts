import {customerEdge} from "../../../lib/customer-edge-commerce.ts";
declare const Deno:{env:{get(name:string):string|undefined};serve(handler:(req:Request)=>Promise<Response>):void};
Deno.serve(req=>customerEdge(req,{
 SUPABASE_URL:Deno.env.get("SUPABASE_URL"),
 SUPABASE_SECRET_KEYS:Deno.env.get("SUPABASE_SECRET_KEYS"),
 POTHEAD_STRIPE_SECRET_KEY:Deno.env.get("POTHEAD_STRIPE_SECRET_KEY"),
 POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:Deno.env.get("POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET"),
 POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:Deno.env.get("POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET"),
 POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED:Deno.env.get("POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED"),
 POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED:Deno.env.get("POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED")
}));

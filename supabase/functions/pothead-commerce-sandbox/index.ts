import {edgeCommerce} from "../../../lib/edge-commerce.ts";
declare const Deno:{env:{get(name:string):string|undefined};serve(handler:(req:Request)=>Promise<Response>):void};
declare const EdgeRuntime:{waitUntil(promise:Promise<unknown>):void}|undefined;
Deno.serve(req=>edgeCommerce(req,{SUPABASE_URL:Deno.env.get("SUPABASE_URL"),SUPABASE_SECRET_KEYS:Deno.env.get("SUPABASE_SECRET_KEYS"),POTHEAD_STRIPE_SECRET_KEY:Deno.env.get("POTHEAD_STRIPE_SECRET_KEY"),POTHEAD_STRIPE_WEBHOOK_SECRET:Deno.env.get("POTHEAD_STRIPE_WEBHOOK_SECRET"),POTHEAD_RESEND_TEST_API_KEY:Deno.env.get("POTHEAD_RESEND_TEST_API_KEY")},fetch,()=>Math.floor(Date.now()/1000),typeof EdgeRuntime==="undefined"?undefined:p=>EdgeRuntime.waitUntil(p)));

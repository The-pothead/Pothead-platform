import {resendWebhook} from "../../../lib/resend-webhook.ts";
declare const Deno:{env:{get(name:string):string|undefined};serve(handler:(req:Request)=>Promise<Response>):void};
Deno.serve(req=>resendWebhook(req,{SUPABASE_URL:Deno.env.get("SUPABASE_URL"),SUPABASE_SECRET_KEYS:Deno.env.get("SUPABASE_SECRET_KEYS"),POTHEAD_RESEND_TEST_WEBHOOK_SECRET:Deno.env.get("POTHEAD_RESEND_TEST_WEBHOOK_SECRET")}));

// PH-033D: redacted sandbox configuration preflight. Never return credential values.
import {commerceConfig,supervisedCommerceConfig} from "./commerce-transport.ts";
import {PREVIEW_ORIGIN} from "./payment-contract.ts";
export function sandboxReadiness(env:Record<string,string|undefined>=process.env){
 const isolated=env.VERCEL_ENV==="preview"&&env.POTHEAD_AUTH_PROJECT_REF==="yozgttytfcfornpsxcie"&&env.POTHEAD_AUTH_URL==="https://yozgttytfcfornpsxcie.supabase.co"&&env.POTHEAD_AUTH_ORIGIN===PREVIEW_ORIGIN&&env.POTHEAD_AUTH_ENABLED==="true";
 const stripeKey=isolated&&/^sk_test_[A-Za-z0-9]+$/.test(env.POTHEAD_STRIPE_SECRET_KEY??"");
 const signingKey=isolated&&/^whsec_[A-Za-z0-9]+$/.test(env.POTHEAD_STRIPE_WEBHOOK_SECRET??"");
 const databaseKey=isolated&&/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(env.POTHEAD_COMMERCE_DB_SECRET??"");
 const workerToken=isolated&&/^[a-f0-9]{64}$/.test(env.POTHEAD_COMMERCE_WORKER_TOKEN??"");
 const webhook=!!commerceConfig(env);
 const manual=!!supervisedCommerceConfig(env);
 const transport=webhook||manual;
 return {isolated,stripeKey,signingKey,databaseKey,workerToken,transport,webhook,checkout:manual&&env.POTHEAD_COMMERCE_CHECKOUT_ENABLED==="true",refund:manual&&env.POTHEAD_REFUND_WORKER_ENABLED==="true",manual};
}

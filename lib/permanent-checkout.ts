// Server-only owner-supervised test checkout on the permanent domain.
// Do not expand preview or real production payment configuration.
import {cookies} from "next/headers";
import {authConfig,isOwner,COOKIE,permanentOwnerSandbox,sameOrigin,PERMANENT_ORIGIN} from "./owner-auth";
import {previewAuth} from "./preview-api";
import {supervisedCommerceConfig,smsPreferencesConfig,canonicalCommerceRequest,permanentGuestAllowed} from "./commerce-transport";
import type {StripeTestConfig} from "./stripe-test";
export function permanentCheckoutCredentials(env:Record<string,string|undefined>=process.env){
 const cfg=authConfig(env),key=env.POTHEAD_PERMANENT_DB_SECRET,secret=env.POTHEAD_PERMANENT_STRIPE_TEST_KEY;
 if(!cfg||!permanentOwnerSandbox(env)||env.POTHEAD_PERMANENT_CHECKOUT_ENABLED!=="true"||!key||!/^sb_secret_[A-Za-z0-9_-]{16,200}$/.test(key)||!secret||!/^sk_test_[A-Za-z0-9]+$/.test(secret))return null;
 return {cfg,key,stripe:{secret,returnOrigin:PERMANENT_ORIGIN} satisfies StripeTestConfig};
}
export async function guestCheckoutAccess(req:Request){
 const p=permanentCheckoutCredentials();
 if(p&&new URL(req.url).origin===PERMANENT_ORIGIN&&sameOrigin(p.cfg,req)&&await isOwner(p.cfg,(await cookies()).get(COOKIE)?.value))return {cfg:p.cfg,c:{key:p.key,stripe:p.stripe},permanent:true};
 const cfg=previewAuth(),c=supervisedCommerceConfig();
 if(!cfg||!c||process.env.POTHEAD_COMMERCE_CHECKOUT_ENABLED!=="true"||!canonicalCommerceRequest(req))return null;
 return {cfg,c,permanent:false};
}
export async function guestPreferencesAccess(req:Request){
 const p=permanentCheckoutCredentials();
 if(p&&new URL(req.url).origin===PERMANENT_ORIGIN&&sameOrigin(p.cfg,req)&&await isOwner(p.cfg,(await cookies()).get(COOKIE)?.value))return {cfg:p.cfg,c:{key:p.key},permanent:true};
 const cfg=previewAuth(),c=smsPreferencesConfig();
 if(!cfg||!c||!canonicalCommerceRequest(req))return null;
 return {cfg,c,permanent:false};
}
export async function allowGuestCode(key:string,code:string,permanent:boolean){
 return !permanent||await permanentGuestAllowed(key,code);
}

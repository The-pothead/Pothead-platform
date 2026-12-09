import test from "node:test";
import assert from "node:assert/strict";
import {checkoutNetworkDigest,customerCheckoutRateGuard} from "../lib/customer-checkout-rate.ts";
import {runCustomerCheckout,parseCustomerCheckoutInput} from "../lib/customer-checkout-transport.ts";
import {issueCheckoutCapability} from "../lib/customer-checkout-session.ts";
const key="a".repeat(64),db="sb_secret_fixtureOnly1234567890",headers=ip=>new Headers({"x-vercel-forwarded-for":ip});
const env={VERCEL_ENV:"preview",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_MENU_V2_CHECKOUT_RATE_ENABLED:"true",POTHEAD_MENU_V2_CHECKOUT_RATE_KEY:key};
test("network digest normalizes IPv6 /64 and IPv4 mapped addresses",()=>{
 const d=ip=>checkoutNetworkDigest(headers(ip),key);
 assert.equal(d("2001:db8:1234:5678::1"),d("2001:0db8:1234:5678:abcd::2"));
 assert.notEqual(d("2001:db8:1234:5678::1"),d("2001:db8:1234:5679::1"));
 assert.equal(d("192.0.2.1"),d("::ffff:192.0.2.1"));
 for(const ip of ["","192.0.2.1, 192.0.2.2","fe80::1%eth0"])assert.throws(()=>d(ip),/PH_CUSTOMER_CHECKOUT_UNAVAILABLE/);
 assert.throws(()=>checkoutNetworkDigest(new Headers({"x-forwarded-for":"192.0.2.1"}),key));
});
test("guard default off, pinned RPC, denial and unavailable fail closed",async()=>{
 assert.equal(customerCheckoutRateGuard({},headers("192.0.2.1"),db),undefined);
 let calls=0;
 const guard=customerCheckoutRateGuard(env,headers("192.0.2.1"),db,async(url,init)=>{
  calls++;assert.equal(url,"https://yozgttytfcfornpsxcie.supabase.co/rest/v1/rpc/pothead_preview_menu_v2_checkout_rate_take");
  assert.deepEqual(JSON.parse(init.body),{p_digest:checkoutNetworkDigest(headers("192.0.2.1"),key),p_action:"issue"});
  assert.equal(init.redirect,"error");return Response.json(calls===1);
 });
 await guard("issue");await assert.rejects(guard("issue"),/PH_CHECKOUT_RATE_LIMIT/);
 await assert.rejects(customerCheckoutRateGuard(env,headers("192.0.2.1"),db,async()=>Response.json({ok:true}))("issue"),/PH_CUSTOMER_CHECKOUT_UNAVAILABLE/);
 await assert.rejects(customerCheckoutRateGuard({...env,VERCEL_ENV:"production"},headers("192.0.2.1"),db,()=>assert.fail("production"))("issue"),/PH_CUSTOMER_CHECKOUT_UNAVAILABLE/);
});
test("new session is limited but existing session and current recovery remain available",async()=>{
 const now=1796826000,issued=issueCheckoutCapability(now),guard=async()=>{throw Error("PH_CHECKOUT_RATE_LIMIT");};
 const start=parseCustomerCheckoutInput({action:"start"});
 await assert.rejects(runCustomerCheckout(start,undefined,now,true,()=>assert.fail("issue after denial"),guard),/PH_CHECKOUT_RATE_LIMIT/);
 assert.deepEqual(await runCustomerCheckout(start,issued.cookieValue,now,true,async a=>{assert.equal(a,"session");return issued.stored;},guard),{result:{expiresAt:issued.stored.expiresAt}});
 assert.deepEqual(await runCustomerCheckout(parseCustomerCheckoutInput({action:"current"}),issued.cookieValue,now,true,async a=>a==="session"?issued.stored:null,guard),{result:null});
});

// Operator-only, read-only compatibility probe against an EXISTING expired
// zero-tax test session. No default secret, object creation, retry or writes.
import {pathToFileURL} from "node:url";
import {STRIPE_API_VERSION} from "../lib/payment-contract.ts";
import {SANDBOX_ACCOUNT_ID} from "../lib/commerce-transport.ts";
const fail=code=>{throw Error("PH_TAX_PROBE_"+code);};
const cents=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999;
const MAX=512*1024;
async function boundedJson(r){
 if(!r.body)fail("RESPONSE");
 const len=r.headers.get("content-length");if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX))fail("RESPONSE");
 const reader=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.byteLength;if(n>MAX){await reader.cancel();fail("RESPONSE");}chunks.push(Buffer.from(x.value));}}finally{reader.releaseLock();}
 const result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
 if(!result||typeof result!=="object"||Array.isArray(result))fail("RESPONSE");return result;
}
export async function probeExistingSandboxTaxRead(key,id,send){
 if(typeof send!=="function"||typeof key!=="string"||!/^rk_test_[A-Za-z0-9]{1,200}$/.test(key)||typeof id!=="string"||!/^cs_test_[A-Za-z0-9]{1,192}$/.test(id))fail("INPUT");
 const requests=[];
 async function get(operation,path){
  const url="https://api.stripe.com"+path;
  const r=await send(url,{method:"GET",headers:{Authorization:"Bearer "+key,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok)fail("HTTP_"+r.status);
  if(r.redirected||(r.url!==""&&r.url!==url))fail("REDIRECT");
  if(r.headers.get("stripe-version")!==STRIPE_API_VERSION)fail("VERSION_UNVERIFIED");
  const rid=r.headers.get("request-id");
  if(!rid||!/^req_[A-Za-z0-9_]{1,196}$/.test(rid)||requests.some(x=>x.requestId===rid)||!/^application\/json(?:;|$)/i.test(r.headers.get("content-type")??""))fail("RESPONSE");
  const body=await boundedJson(r);requests.push({operation,requestId:rid});return body;
 }
 const account=await get("account","/v1/account");
 if(account.object!=="account"||account.id!==SANDBOX_ACCOUNT_ID)fail("ACCOUNT");
 const session=await get("session","/v1/checkout/sessions/"+id+"?expand%5B%5D=total_details.breakdown");
 if(session.object!=="checkout.session"||session.id!==id||session.livemode!==false||session.mode!=="payment"||session.status!=="expired"||session.payment_status!=="unpaid"||session.currency!=="usd"||session.metadata?.environment!=="pothead-v2-customer-test"||session.automatic_tax?.enabled!==false||!cents(session.amount_subtotal)||session.amount_total!==session.amount_subtotal||session.total_details?.amount_tax!==0||session.total_details.amount_discount!==0||session.total_details.amount_shipping!==0||!Array.isArray(session.total_details.breakdown?.taxes)||session.total_details.breakdown.taxes.length!==0)fail("SESSION");
 const page=await get("lines","/v1/checkout/sessions/"+id+"/line_items?limit=100&expand%5B%5D=data.taxes.rate");
 if(page.object!=="list"||page.url!=="/v1/checkout/sessions/"+id+"/line_items"||page.has_more!==false||!Array.isArray(page.data)||page.data.length<1||page.data.length>100)fail("LINES");
 let total=0;const seen=new Set();
 for(const row of page.data){
  if(row?.object!=="item"||typeof row.id!=="string"||!/^li_[A-Za-z0-9_]{1,197}$/.test(row.id)||seen.has(row.id)||row.currency!=="usd"||row.quantity!==1||!cents(row.amount_subtotal)||row.amount_total!==row.amount_subtotal||row.amount_tax!==0||row.amount_discount!==0||!Array.isArray(row.taxes)||row.taxes.length!==0||row.price?.livemode!==false||row.price?.unit_amount!==row.amount_subtotal)fail("LINES");
  seen.add(row.id);total+=row.amount_total;
 }
 if(total!==session.amount_total)fail("TOTAL");
 return {classification:"existing_zero_tax_read_only",accountVerified:true,apiVersion:STRIPE_API_VERSION,requests,lineCount:page.data.length,totalCents:total,expandedTaxArraysVerified:true,nonzeroTaxVerified:false,providerExecutionAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==3)fail("INPUT");
  const result=await probeExistingSandboxTaxRead(process.env.POTHEAD_TAX_READ_KEY,process.argv[2],fetch);
  console.log(JSON.stringify(result,null,2));
 }catch(e){
  // Never print provider response bodies, secrets, session URLs or arbitrary exceptions.
  console.error(typeof e?.message==="string"&&/^PH_TAX_PROBE_(?:INPUT|RESPONSE|HTTP_[0-9]{3}|REDIRECT|VERSION_UNVERIFIED|ACCOUNT|SESSION|LINES|TOTAL)$/.test(e.message)?e.message:"PH_TAX_PROBE_UNAVAILABLE");
  process.exitCode=1;
 }
}

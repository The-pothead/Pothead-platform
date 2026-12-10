// PAY-07 dedicated read-only transport candidate. No default fetch, runtime route,
// writes, credential loading, retries, or payment permission.
import {STRIPE_API_VERSION} from "./payment-contract.ts";
import {SANDBOX_ACCOUNT_ID} from "./commerce-transport.ts";
type Dict=Record<string,unknown>;
type Target={experimentId:string;sessionId:string;rateId:string};
const invalid=():never=>{throw Error("PH_TAX_SANDBOX_READ_INVALID");};
const obj=(v:unknown):v is Dict=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const token=(v:unknown,p:string):v is string=>typeof v==="string"&&v.length<=200&&v.startsWith(p)&&v.length>p.length&&/^[A-Za-z0-9_]+$/.test(v);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_BYTES=512*1024;
const meta=(v:unknown)=>obj(v)?{environment:v.environment,experiment_id:v.experiment_id}:null;
type Scalar=string|number|boolean|null|undefined;
const scalar=(v:unknown):Scalar=>typeof v==="string"||typeof v==="number"||typeof v==="boolean"||v===null?v:undefined;
const fields=<K extends string>(v:Dict,keys:readonly K[]):Record<K,Scalar>=>Object.fromEntries(keys.map(k=>[k,scalar(v[k])])) as Record<K,Scalar>;
async function boundedJson(r:Response){
 if(!r.body)return invalid();
 const len=r.headers.get("content-length");
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX_BYTES))return invalid();
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{
  for(;;){const x=await reader.read();if(x.done)break;n+=x.value.byteLength;if(n>MAX_BYTES){await reader.cancel();return invalid();}chunks.push(x.value);}
 }finally{reader.releaseLock();}
 const all=new Uint8Array(n);let pos=0;for(const c of chunks){all.set(c,pos);pos+=c.byteLength;}
 const v:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(all));
 if(!obj(v))return invalid();return v;
}
/** Candidate for an explicitly authorized operator only. Four fixed GETs;
 * actual Stripe response-version headers and nonzero expanded tax shape
 * remain unverified. Returned evidence is projected, not raw response data. */
export async function readTaxSandboxEvidence(secret:string,target:Target,send:typeof fetch){
 try{
  if(typeof send!=="function"||typeof secret!=="string"||! /^(?:sk|rk)_test_[A-Za-z0-9]{1,200}$/.test(secret)||!target||!uuid.test(target.experimentId)||!token(target.sessionId,"cs_test_")||!token(target.rateId,"txr_"))return invalid();
  const {experimentId,sessionId,rateId}=target;
  const requests:{operation:string;requestId:string;apiVersion:string}[]=[];
  async function get(operation:string,path:string){
   const url="https://api.stripe.com"+path;
   const r=await send(url,{method:"GET",headers:{Authorization:"Bearer "+secret,"Stripe-Version":STRIPE_API_VERSION,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
   const version=r.headers.get("stripe-version"),requestId=r.headers.get("request-id");
   if(!r.ok||r.redirected||(r.url!==""&&r.url!==url)||version!==STRIPE_API_VERSION||!token(requestId,"req_")||!/^application\/json(?:;|$)/i.test(r.headers.get("content-type")??""))return invalid();
   const v=await boundedJson(r);requests.push({operation,requestId,apiVersion:version});return v;
  }
  const account=await get("account","/v1/account");
  if(account.object!=="account"||account.id!==SANDBOX_ACCOUNT_ID)return invalid();
  const session=await get("session","/v1/checkout/sessions/"+sessionId+"?expand%5B%5D=total_details.breakdown");
  const m=meta(session.metadata);
  if(session.object!=="checkout.session"||session.id!==sessionId||session.livemode!==false||session.mode!=="payment"||session.currency!=="usd"||session.status!=="open"||session.payment_status!=="unpaid"||session.payment_intent!==null||session.client_reference_id!==experimentId||m?.environment!=="fictional_tax_parity"||m.experiment_id!==experimentId||!obj(session.metadata)||Object.hasOwn(session.metadata,"reservation_id")||!obj(session.automatic_tax)||session.automatic_tax.enabled!==false||!obj(session.total_details))return invalid();
  const rate=await get("rate","/v1/tax_rates/"+rateId);
  const rm=meta(rate.metadata);
  if(rate.object!=="tax_rate"||rate.id!==rateId||rate.livemode!==false||rate.active!==true||rate.inclusive!==false||rm?.environment!=="fictional_tax_parity"||rm.experiment_id!==experimentId)return invalid();
  const page=await get("lines","/v1/checkout/sessions/"+sessionId+"/line_items?limit=100&expand%5B%5D=data.taxes.rate");
  if(page.object!=="list"||page.has_more!==false||page.url!=="/v1/checkout/sessions/"+sessionId+"/line_items"||!Array.isArray(page.data)||page.data.length<1||page.data.length>100)return invalid();
  const seen=new Set<string>();
  const lines=page.data.map((row:unknown)=>{
   if(!obj(row)||row.object!=="item"||!token(row.id,"li_")||seen.has(row.id)||!obj(row.price)||!Array.isArray(row.taxes)||row.taxes.length>1)return invalid();
   seen.add(row.id);
   const taxes=row.taxes.map((t:unknown)=>{
    // Deliberately narrow candidate; never infer rate assignment from amounts.
    if(!obj(t)||!obj(t.rate)||t.rate.object!=="tax_rate"||t.rate.id!==rateId||t.rate.livemode!==false||!Number.isSafeInteger(t.amount)||typeof t.amount!=="number"||t.amount<0)return invalid();
    return {amount:t.amount,rate:{id:t.rate.id,object:t.rate.object,livemode:t.rate.livemode}};
   });
   return {...fields(row,["id","object","quantity","currency","amount_discount","amount_subtotal","amount_tax","amount_total"]),price:fields(row.price,["id","object","livemode","currency","type","billing_scheme","tax_behavior","unit_amount"]),taxes};
  });
  return {readOnly:true as const,providerExecutionAuthorized:false as const,accountId:SANDBOX_ACCOUNT_ID,apiVersion:STRIPE_API_VERSION,requests,session:{...fields(session,["id","object","livemode","mode","currency","status","payment_status","payment_intent","client_reference_id","amount_subtotal","amount_total"]),metadata:m,automatic_tax:{enabled:false},total_details:fields(session.total_details,["amount_tax","amount_discount","amount_shipping"])},rate:{...fields(rate,["id","object","active","livemode","inclusive","percentage","rate_type","flat_amount"]),metadata:rm},page:{object:"list",has_more:false,url:page.url,data:lines}};
 }catch{return invalid();}
}

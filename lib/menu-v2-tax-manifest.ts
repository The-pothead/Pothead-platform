// Offline PAY-07 manifest binding candidate. Node-only, no provider calls.
// Digest must be independently retained by a trusted experiment controller.
// This is integrity comparison, not a signature or proof of Stripe provenance.
import {createHash} from "node:crypto";
import {v2PaymentQuote,type Amounts} from "./menu-v2-payment-contract.ts";
import {normalizeFictionalStripeTaxObservation} from "./menu-v2-stripe-tax-observation.ts";
import {compareTaxParity} from "./menu-v2-tax-parity.ts";
type Input=Parameters<typeof normalizeFictionalStripeTaxObservation>[1];
type Identity=Pick<Input,"experimentId"|"sessionId"|"bindings">;
type Calculator=Parameters<typeof compareTaxParity>[1];
const invalid=():never=>{throw Error("PH_TAX_MANIFEST_INVALID");};
const token=(v:unknown,prefix:string):v is string=>typeof v==="string"&&v.length>prefix.length&&v.length<=200&&v.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(v);
/** Canonical ordered snapshot; includes zero-price charges and tax flags.
 * Price bindings are canonicalized into original charge order. */
export function fictionalTaxManifestDigest(amounts:Amounts,identity:Identity){
 if(!identity||!token(identity.sessionId,"cs_test_"))return invalid();
 const a=v2PaymentQuote(identity.experimentId,amounts,1800000000,1800002100).amounts;
 if(a.policy.mode!=="configured"||a.policy.rateBasisPoints<=0||a.taxCents<=0||typeof a.version!=="string"||a.version.trim().length===0||a.version.length>200)return invalid();
 const positive=a.lines.filter(l=>l.cents>0);
 if(positive.length<1||positive.length>100||!Array.isArray(identity.bindings)||identity.bindings.length!==positive.length)return invalid();
 const refs=new Set(positive.map(l=>l.id)),byRef=new Map<string,string>(),prices=new Set<string>();
 for(const b of identity.bindings){
  if(!b||!token(b.priceId,"price_")||!refs.has(b.reference)||byRef.has(b.reference)||prices.has(b.priceId))return invalid();
  byRef.set(b.reference,b.priceId);prices.add(b.priceId);
 }
 const p=a.policy;
 const payload=["pothead-fictional-tax-manifest-v1",identity.experimentId,identity.sessionId,a.currency,a.version,[p.id,p.revision,p.mode,p.rateBasisPoints,p.rounding],[a.subtotalCents,a.taxableCents,a.taxCents,a.totalCents],a.lines.map(l=>[l.id,l.kind,l.key,l.label,l.cents,l.taxable,byRef.get(l.id)??null])];
 return createHash("sha256").update(JSON.stringify(payload),"utf8").digest("hex");
}
/** Only the independently retained digest may be supplied as the expectation.
 * No digest is read from the provider response. A match remains diagnostic. */
export function verifyFictionalTaxManifest(amounts:Amounts,calculator:Calculator,input:Input,expectedDigest:string){
 if(typeof expectedDigest!=="string"||!/^[a-f0-9]{64}$/.test(expectedDigest)||fictionalTaxManifestDigest(amounts,input)!==expectedDigest)return invalid();
 const observation=normalizeFictionalStripeTaxObservation(amounts,input);
 return {previewOnly:true as const,manifestDigest:expectedDigest,observation,parity:compareTaxParity(amounts,calculator,observation)};
}

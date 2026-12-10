// PAY-07 fictional refund dependency candidate. Not an approved business policy.
// No Stripe calls, payment/stock changes, or refund authorization.
import {previewTaxRefund} from "./menu-v2-tax-refund-preview.ts";
import {compareTaxParity} from "./menu-v2-tax-parity.ts";
type Args=Parameters<typeof previewTaxRefund>;
const invalid=():never=>{throw Error("PH_TAX_REFUND_GROUP_INVALID");};
/** Group every positive charge for a potato ticket; standalone extras remain
 * whole original charge lines (which may include several servings).
 * Unknown charge shapes or missing base charges fail closed. */
export function previewGroupedTaxRefund(amounts:Args[0],calculator:Args[1],observation:Args[2],history:Args[3],request:Args[4]){
 if(!compareTaxParity(amounts,calculator,observation).matched)return invalid();
 const groups=new Map<string,string[]>();
 const bases=new Set<string>();
 for(const l of amounts.lines){
  let group:string;
  const m=/^(p[1-4]):(base|t(?:0|[1-9][0-9]*)|container|combo)$/.exec(l.id);
  if(m){
   group=m[1];
   const suffix=m[2];
   const kind=suffix==="base"?"potato":suffix.startsWith("t")?"topping":suffix;
   if(l.kind!==kind)return invalid();
   if(suffix==="base"){
    if(l.cents<=0)return invalid();
    bases.add(group);
   }
  }else if((l.kind==="side"||l.kind==="drink")&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(l.key)&&l.id===l.kind+":"+l.key){
   group=l.id;
  }else return invalid();
  if(l.cents>0){const refs=groups.get(group)??[];refs.push(l.id);groups.set(group,refs);}
 }
 if(bases.size===0||[...groups.keys()].some(g=>/^p[1-4]$/.test(g)&&!bases.has(g)))return invalid();
 // First validate all original amounts and history via the lower-level contract.
 const result=previewTaxRefund(amounts,calculator,observation,history,request);
 const complete=(references:string[])=>{
  const chosen=new Set(references);
  for(const refs of groups.values()){
   const n=refs.filter(ref=>chosen.has(ref)).length;
   if(n!==0&&n!==refs.length)return false;
  }
  return true;
 };
 // Even failed/canceled historical attempts must follow the candidate contract;
 // imported legacy exceptions require explicit policy instead of guessing.
 if(!complete(request.references)||history.some(entry=>!complete(entry.lines.map(l=>l.reference))))return invalid();
 return {...result,grouping:"fictional_whole_ticket" as const,groups:[...groups.entries()].filter(([,refs])=>refs.every(ref=>request.references.includes(ref))).map(([group,references])=>({group,references:[...references]}))};
}

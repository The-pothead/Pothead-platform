// PAY-07 offline lifecycle fixture. In-memory only, not durable or authenticated.
// Never calls a provider, grants permission, opens checkout, or writes commerce data.
import {planFictionalTaxExperiment} from "./menu-v2-tax-experiment-plan.ts";
import {fictionalTaxManifestDigest,verifyFictionalTaxManifest} from "./menu-v2-tax-manifest.ts";
type PlanArgs=Parameters<typeof planFictionalTaxExperiment>;
type Identity=Parameters<typeof fictionalTaxManifestDigest>[1];
type ObservationInput=Parameters<typeof verifyFictionalTaxManifest>[2];
type Stage="planned"|"bound"|"matched"|"stopped";
type RecordEntry={sequence:number;stage:Stage;code:string};
const invalid=():never=>{throw Error("PH_TAX_EXPERIMENT_STATE_INVALID");};
/** This supervised fixture deliberately has no automatic retry or restore.
 * Its closure protects original amounts and history from returned-object mutation.
 * Real execution still requires an independent durable write-once evidence store,
 * verified provider identities and an authorized controller. */
export function createOfflineTaxExperiment(...args:PlanArgs){
 const [experimentId,amounts,calculator]=structuredClone(args);
 const plan=planFictionalTaxExperiment(experimentId,amounts,calculator);
 if(!plan.ready)return invalid();
 let stage:Stage="planned";
 let digest:string|null=null;
 const records:RecordEntry[]=[{sequence:1,stage,code:"fixture_plan_ready"}];
 function record(next:Stage,code:string){
  stage=next;records.push({sequence:records.length+1,stage:next,code});
 }
 function snapshot(){
  return {previewOnly:true as const,providerExecutionAuthorized:false as const,experimentId,stage,manifestDigest:digest,plan:structuredClone(plan),records:structuredClone(records)};
 }
 function bind(identity:Identity){
  if(stage!=="planned")return invalid();
  try{
   if(identity.experimentId!==experimentId)return invalid();
   digest=fictionalTaxManifestDigest(amounts,identity);
  }catch{
   record("stopped","manifest_binding_invalid");
   return invalid();
  }
  record("bound","fixture_manifest_bound");
  return snapshot();
 }
 function observe(input:ObservationInput){
  if(stage!=="bound"||digest===null)return invalid();
  try{
   const result=verifyFictionalTaxManifest(amounts,calculator,input,digest);
   if(!result.parity.matched){
    record("stopped",result.parity.reason);
    return {snapshot:snapshot(),evidence:null};
   }
   record("matched","fictional_calculation_match");
   return {snapshot:snapshot(),evidence:structuredClone(result.observation)};
  }catch{
   record("stopped","observation_invalid");
   return {snapshot:snapshot(),evidence:null};
  }
 }
 function stop(){
  if(stage!=="planned"&&stage!=="bound")return invalid();
  record("stopped","operator_stop");
  return snapshot();
 }
 return {snapshot,bind,observe,stop};
}

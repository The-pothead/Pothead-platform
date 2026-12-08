// Display-only historical releases. Never treat these records as current menu availability.
export type ArchivedExperiment={number:number;label:string;description:string;releaseLabel:string;pickupEnd:string};
export type ExperimentArchive={state:"ready"|"unavailable";experiments:ArchivedExperiment[]};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max:number,empty=false):v is string=>typeof v==="string"&&v.length<=max&&(empty||!!v.trim());
function bad():never{throw Error("PH_INVALID_EXPERIMENT_ARCHIVE");}
export function readExperimentArchive(v:unknown):ArchivedExperiment[]{
 if(!obj(v)||!exact(v,["previewOnly","experiments"])||v.previewOnly!==true||!Array.isArray(v.experiments)||v.experiments.length>20)return bad();
 const seen=new Set<number>();
 return v.experiments.map(e=>{
  if(!obj(e)||!exact(e,["number","label","description","releaseLabel","pickupEnd"])||typeof e.number!=="number"||!Number.isSafeInteger(e.number)||e.number<1||e.number>9999||seen.has(e.number)||!text(e.label,120)||!text(e.description,2000,true)||!text(e.releaseLabel,120)||!text(e.pickupEnd,64)||!Number.isFinite(Date.parse(e.pickupEnd)))return bad();
  seen.add(e.number);return e as ArchivedExperiment;
 });
}

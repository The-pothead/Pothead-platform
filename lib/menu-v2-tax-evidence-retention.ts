// PAY-07 local POSIX evidence retention candidate; no network, credentials,
// database, route or provider execution. Requires trusted directory ancestors
// and an independently retained journal head. Never retries an uncertain write.
import {createHash} from "node:crypto";
import {constants,closeSync,fstatSync,fsyncSync,openSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {integrateOfflineTaxEvidence} from "./menu-v2-tax-integrated-evidence.ts";
import {appendOfflineTaxJournal,readOfflineTaxJournal} from "./menu-v2-tax-evidence-journal.ts";
type Args=Parameters<typeof integrateOfflineTaxEvidence>;
type Report=ReturnType<typeof integrateOfflineTaxEvidence>["report"];
const invalid=():never=>{throw Error("PH_TAX_EVIDENCE_RETENTION_INVALID");};
const MAX_BYTES=128*1024;
const hash=(v:Buffer)=>createHash("sha256").update(v).digest("hex");
const payloadName=(id:string)=>"evidence-"+id+".json";
/** Re-run the integrated verification before writing. The create-only payload
 * is flushed before the matched journal record binds its exact byte digest.
 * If either write fails, stop; do not overwrite an orphan or retry automatically. */
export function retainOfflineTaxEvidence(root:string,expectedBoundHead:string,...args:Args){
 const identity=args[2],id=identity.experimentId,expectedManifest=args[3];
 const bound=readOfflineTaxJournal(root,id,expectedBoundHead).at(-1);
 if(!bound||bound.stage!=="bound"||bound.manifestDigest!==expectedManifest)return invalid();
 const result=integrateOfflineTaxEvidence(...args);
 const bytes=Buffer.from(JSON.stringify(result.report),"utf8");
 if(bytes.length<1||bytes.length>MAX_BYTES||hash(bytes)!==result.evidenceDigest)return invalid();
 const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{
  const fd=openSync(join(root,payloadName(id)),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
  fsyncSync(dir);
 }finally{closeSync(dir);}
 const matched=appendOfflineTaxJournal(root,id,expectedBoundHead,{stage:"matched",planDigest:bound.planDigest,manifestDigest:expectedManifest,evidenceDigest:result.evidenceDigest});
 return {previewOnly:true as const,providerExecutionAuthorized:false as const,journalHead:matched.digest,evidenceDigest:result.evidenceDigest};
}
/** Read only with a trusted external head, never by accepting the latest
 * on-disk record as authority. This is integrity, not provider authentication. */
export function readRetainedOfflineTaxEvidence(root:string,id:string,expectedHead:string){
 const matched=readOfflineTaxJournal(root,id,expectedHead).at(-1);
 if(!matched||matched.stage!=="matched"||!matched.evidenceDigest)return invalid();
 const fd=openSync(join(root,payloadName(id)),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 let bytes:Buffer;
 try{
  const s=fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid?.()||(s.mode&0o077)!==0||s.size<1||s.size>MAX_BYTES)return invalid();
  bytes=readFileSync(fd);
 }finally{closeSync(fd);}
 if(bytes.length<1||bytes.length>MAX_BYTES||hash(bytes)!==matched.evidenceDigest)return invalid();
 const report=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)) as Report;
 if(!report||report.version!==1||report.classification!=="offline_candidate_only"||report.previewOnly!==true||report.providerExecutionAuthorized!==false||report.experimentId!==id||report.manifestDigest!==matched.manifestDigest)return invalid();
 return {report,evidenceDigest:matched.evidenceDigest,journalHead:matched.digest};
}

// PAY-07 offline POSIX journal candidate. No provider, database or runtime route.
// Requires trusted operator-owned local directory and independent head retention.
// Hashes detect changes against a retained anchor; they do not authenticate Stripe.
import {createHash} from "node:crypto";
import {constants,closeSync,fstatSync,fsyncSync,lstatSync,openSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {isAbsolute,join} from "node:path";
type Stage="planned"|"bound"|"matched"|"stopped";
type Event={stage:Stage;planDigest:string;manifestDigest:string|null;evidenceDigest?:string|null};
type Entry=Event&{evidenceDigest:string|null;version:2;experimentId:string;sequence:number;previousDigest:string|null;digest:string};
const invalid=():never=>{throw Error("PH_TAX_JOURNAL_INVALID");};
const hex=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const hash=(e:Omit<Entry,"digest">)=>createHash("sha256").update(JSON.stringify(["pothead-offline-tax-journal-v2",e.experimentId,e.sequence,e.previousDigest,e.stage,e.planDigest,e.manifestDigest,e.evidenceDigest])).digest("hex");
function checkRoot(root:string,id:string){
 if(process.platform==="win32"||typeof process.getuid!=="function"||!isAbsolute(root)||!uuid(id))return invalid();
 const s=lstatSync(root);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077)!==0)return invalid();
}
function checkEvent(e:Event,prev:Entry|undefined){
 if(!e||!hex(e.planDigest)||(e.manifestDigest!==null&&!hex(e.manifestDigest)))return invalid();
 if(e.stage==="matched"? !hex(e.evidenceDigest): e.evidenceDigest!==undefined&&e.evidenceDigest!==null)return invalid();
 if(!prev){if(e.stage!=="planned"||e.manifestDigest!==null)return invalid();return;}
 if(e.planDigest!==prev.planDigest)return invalid();
 if(prev.stage==="planned"){
  if(e.stage==="bound"&&hex(e.manifestDigest))return;
  if(e.stage==="stopped"&&e.manifestDigest===null)return;
 }else if(prev.stage==="bound"&&(e.stage==="matched"||e.stage==="stopped")&&e.manifestDigest===prev.manifestDigest)return;
 return invalid();
}
function read(root:string,id:string){
 checkRoot(root,id);
 const names=readdirSync(root).filter(n=>n.startsWith(id+".")).sort();
 if(names.length>3)return invalid();
 const entries:Entry[]=[];
 for(let i=0;i<names.length;i++){
  if(names[i]!==id+"."+(i+1)+".json")return invalid();
  const fd=openSync(join(root,names[i]),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let e:Entry;
  try{
   const s=fstatSync(fd);
   if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid?.()||(s.mode&0o077)!==0||s.size<1||s.size>4096)return invalid();
   e=JSON.parse(readFileSync(fd,"utf8")) as Entry;
  }finally{closeSync(fd);}
  const prev=entries.at(-1);
  if(!e||Object.keys(e).sort().join(",")!=="digest,evidenceDigest,experimentId,manifestDigest,planDigest,previousDigest,sequence,stage,version"||e.version!==2||e.experimentId!==id||e.sequence!==i+1||e.previousDigest!==(prev?.digest??null)||!hex(e.digest)||e.digest!==hash(e))return invalid();
  checkEvent(e,prev);entries.push(e);
 }
 return entries;
}
/** Caller must retain expectedHead separately. Truncation or substitution
 * against that anchor is rejected. Empty history is only valid with null. */
export function readOfflineTaxJournal(root:string,id:string,expectedHead:string|null){
 const entries=read(root,id);
 if((entries.at(-1)?.digest??null)!==expectedHead)return invalid();
 return entries;
}
/** Exclusive file creation; no overwrite, unlink or automatic retry.
 * A crash/partial record blocks continuation. The caller must reconcile any
 * ambiguous write and retain the returned digest independently before proceeding. */
export function appendOfflineTaxJournal(root:string,id:string,expectedHead:string|null,event:Event){
 const entries=readOfflineTaxJournal(root,id,expectedHead),prev=entries.at(-1);
 checkEvent(event,prev);
 const base={version:2 as const,experimentId:id,sequence:entries.length+1,previousDigest:expectedHead,stage:event.stage,planDigest:event.planDigest,manifestDigest:event.manifestDigest,evidenceDigest:event.evidenceDigest??null};
 const entry={...base,digest:hash(base)};
 const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{
  const fd=openSync(join(root,id+"."+entry.sequence+".json"),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,JSON.stringify(entry)+"\n","utf8");fsyncSync(fd);}finally{closeSync(fd);}
  fsyncSync(dir);
 }finally{closeSync(dir);}
 return entry;
}

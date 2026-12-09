// Local operator utility; never provisions the database or sends a network request.
import {randomBytes,createHash} from "node:crypto";
import {open,lstat} from "node:fs/promises";
import {isAbsolute,dirname} from "node:path";
import {pathToFileURL} from "node:url";
export async function prepareMonitorCredential(path,now=Date.now()){
 if(process.platform==="win32")throw Error("PH_PRIVATE_POSIX_DIRECTORY_REQUIRED");
 if(typeof path!=="string"||!isAbsolute(path)||!Number.isSafeInteger(now)||now<0)throw Error("PH_MONITOR_PREPARATION_INVALID");
 const parent=await lstat(dirname(path));
 if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.mode&0o077)!==0||parent.uid!==process.getuid())throw Error("PH_PRIVATE_DIRECTORY_REQUIRED");
 const token=randomBytes(32).toString("hex"),digest=createHash("sha256").update(token,"utf8").digest("hex");
 const expiresAt=new Date(now+7*86400000).toISOString();
 const f=await open(path,"wx",0o600);
 try{await f.writeFile("POTHEAD_MONITOR_TOKEN="+token+"\n",{encoding:"utf8"});await f.sync();}finally{await f.close();}
 // The digest cannot authorize the monitor. Do not print token, path or file contents.
 return {previewOnly:true,tokenDigest:digest,expiresAt};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{if(process.argv.length!==3)throw Error("PH_MONITOR_PREPARATION_INVALID");console.log(JSON.stringify(await prepareMonitorCredential(process.argv[2])));}
 catch{console.error("PH_MONITOR_PREPARATION_FAILED");process.exitCode=2;}
}

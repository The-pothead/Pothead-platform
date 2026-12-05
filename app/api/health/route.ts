import {previewConnection} from "../../../lib/preview-api";
export const dynamic="force-dynamic";
export async function GET(){
 const headers={"Cache-Control":"no-store"};
 const cfg=previewConnection();
 if(!cfg)return Response.json({status:"ok",mode:"scaffold",database:"not-connected",ordering:"disabled"},{headers});
 try{
  const r=await fetch(cfg.url+"/auth/v1/health",{headers:{apikey:cfg.key},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
  return Response.json({status:r.ok?"ok":"unavailable",mode:"isolated-preview",database:r.ok?"auth-reachable":"unavailable",ordering:"owner-test-only"},{status:r.ok?200:503,headers});
 }catch{return Response.json({status:"unavailable",mode:"isolated-preview",database:"unavailable",ordering:"disabled"},{status:503,headers});}
}

// Preview-only external scheduler entrypoint. No schedule is installed by this file.
// Supply the worker bearer secret through the scheduler's secret manager.
const origin="https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app";
const secret=process.env.POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET;
if(process.env.POTHEAD_MENU_V2_CUSTOMER_SCHEDULER_ENABLED!=="true"||!secret||! /^[a-f0-9]{64}$/.test(secret)){
 console.error("Preview scheduler disabled or worker credential missing.");
 process.exitCode=1;
}else{
 const paths=["/api/internal/customer-recovery","/api/internal/customer-refunds"];
 const results=await Promise.all(paths.map(async path=>{
  try{
   const r=await fetch(origin+path,{method:"POST",headers:{Authorization:"Bearer "+secret,Accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(65000)});
   // Never log returned provider data, reservation IDs, headers or secrets.
   if(!r.ok)return {worker:path.endsWith("refunds")?"refund":"payment",ok:false,status:r.status};
   const data=await r.json();
   const refund=path.endsWith("refunds");
   const ok=refund?Number.isSafeInteger(data?.processed)&&data.processed>=0&&data.processed<=1&&data.state!=="uncertain"&&data.result?.state!=="review"&&data.result?.code!=="retryable_failure":Number.isSafeInteger(data?.failed)&&data.failed===0&&Number.isSafeInteger(data?.reviews)&&data.reviews===0;
   return {worker:refund?"refund":"payment",ok,status:r.status};
  }catch{return {worker:path.endsWith("refunds")?"refund":"payment",ok:false,status:null};}
 }));
 console.log(JSON.stringify(results));
 if(results.some(r=>!r.ok))process.exitCode=1;
}

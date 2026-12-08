// Preview-only external runner. No schedule is installed by this file.
// Probe verifies credentials without enabling work; tick requires opt-in.
const endpoint="https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-customer-sandbox";
const secret=process.env.POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET;
const action=process.argv[2]??"tick";
if(process.argv.length>3||!["probe","tick"].includes(action)||!secret||!/^[a-f0-9]{64}$/.test(secret)||action==="tick"&&process.env.POTHEAD_MENU_V2_CUSTOMER_SCHEDULER_ENABLED!=="true"){
 console.error("Invalid action, worker credential missing, or scheduler disabled.");process.exitCode=1;
}else{
 try{
  const r=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({action}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(65000)});
  const b=await r.json().catch(()=>null);
  const ok=r.ok&&b?.ok===true;
  // No raw response, headers, IDs or secrets in scheduler logs.
  console.log(JSON.stringify({action,status:r.status,ok,...(action==="probe"?{stripeVerified:b?.stripeVerified===true,databaseVerified:b?.databaseVerified===true,edgeEnabled:b?.edgeEnabled===true,refundSubmissionEnabled:b?.refundSubmissionEnabled===true}:{})}));
  if(!ok)process.exitCode=1;
 }catch{console.error("Customer preview worker unavailable.");process.exitCode=1;}
}

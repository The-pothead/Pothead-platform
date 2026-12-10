import {isOwnerSection} from "../../lib/owner-dashboard";
import {redirect} from "next/navigation";
import SiteNav from "../site-nav";
import {ownerWorkspaceQuery,isOwnerRouteId} from "../../lib/owner-payment-navigation";
import DemoOperations from "./demo-operations";
import {cookies,headers} from "next/headers";
import {ownerRpc,ownerWorkspaceConfig} from "../../lib/preview-api";
import type {Snapshot} from "./payment-manager";
import {authConfig,COOKIE,isOwner} from "../../lib/owner-auth";
export const dynamic="force-dynamic";
export default async function Owner({searchParams}:{searchParams:Promise<{state?:string;section?:string;drop?:string;order?:string}>}){
  const config=authConfig();
  const params=await searchParams;
  const state=params.state;
  const paymentQuery=ownerWorkspaceQuery(params);
  if(process.env.VERCEL_ENV==="production"&&!config)redirect("https://the-pothead-git-ph-011-application-foundation-v-and-l.vercel.app/owner"+paymentQuery);
  const requestHost=(await headers()).get("host");
  const canonical=config&&requestHost===new URL(config.origin).host;
  const authorized=canonical&&config?await isOwner(config,(await cookies()).get(COOKIE)?.value):false;
  if(authorized){
    const initialSection=isOwnerSection(params.section)?params.section:"overview";
    const initialDrop=initialSection==="payments"&&isOwnerRouteId(params.drop)?params.drop:"";
    const cfg=ownerWorkspaceConfig();
    const report=initialDrop&&cfg?await ownerRpc(cfg,(await cookies()).get(COOKIE)?.value,"payments",{p_drop:initialDrop,p_offset:0}):null;
    const initialData=report?.ok?report.data as Snapshot:null;
    return <main className="owner-app"><DemoOperations initialSection={initialSection} initialPaymentDrop={initialDrop} initialPaymentData={initialData} initialPaymentOrder={isOwnerRouteId(params.order)?params.order:""}/></main>;
  }
  return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#owner-sign-in">Skip to sign in</a><SiteNav ownerPage/>
    <section className="ph-compact-intro"><p className="eyebrow">PRIVATE OWNER WORKSPACE</p><h1 id="owner-sign-in" tabIndex={-1}>Sign in.</h1>
    {!config?<div className="notice">Owner authentication is not enabled yet. No operational or customer data is available here.</div>:!canonical?<div className="notice">Open the protected owner portal using its configured address. <a href={config.origin+"/owner"+paymentQuery} style={{textDecoration:"underline"}}>Continue to owner sign in</a></div>:
    <div className="checkout"><h2>Welcome back</h2>
      {state==="denied"&&<p role="alert" className="notice">Unable to sign in. Check your email and password and try again.</p>}
      {state==="origin"&&<p role="alert" className="notice">Sign-in request rejected by the site security check. Refresh this page and try again. If this persists, report error PH-AUTH-ORIGIN.</p>}
      {state==="revocation-unverified"&&<p role="alert" className="notice">Browser session cleared; remote sign-out could not be verified.</p>}
      {state==="signed-out"&&<p role="status">Signed out.</p>}
      <form method="post" action={"/api/owner/login"+paymentQuery}><label>Email<input name="email" type="email" autoComplete="username" maxLength={254} required/></label><label>Password<input name="password" type="password" autoComplete="current-password" maxLength={1024} required/></label><button className="cta" type="submit">Sign in</button></form>
      <small className="muted">Private test workspace</small></div>}
    </section></main></div>
}

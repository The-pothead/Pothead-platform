import Link from "next/link";
import DemoOperations from "./demo-operations";
import {cookies,headers} from "next/headers";
import {authConfig,COOKIE,isOwner} from "../../lib/owner-auth";
export const dynamic="force-dynamic";
export default async function Owner({searchParams}:{searchParams:Promise<{state?:string}>}){
  const config=authConfig();
  const state=(await searchParams).state;
  const requestHost=(await headers()).get("host");
  const canonical=config&&requestHost===new URL(config.origin).host;
  const authorized=canonical&&config?await isOwner(config,(await cookies()).get(COOKIE)?.value):false;
  return <main className="wrap"><Link href="/" className="brand">THE POTHEAD<span>.</span></Link>
    <section className="hero"><p className="eyebrow">OWNER ACCESS · DEVELOPMENT PREVIEW</p><h1>Operations.</h1>
    {!config?<div className="notice">Owner authentication is not enabled yet. No operational or customer data is available here.</div>:!canonical?<div className="notice">Open the protected owner portal using its permanent preview address. <a href={config.origin+"/owner"} style={{textDecoration:"underline"}}>Continue to owner sign in</a></div>:authorized?
    <><div className="notice">Authorized owner session. Fictional test operations only.</div><form method="post" action="/api/owner/logout"><button className="cta" type="submit">Sign out</button></form><DemoOperations/></>:
    <div className="checkout"><h2>Owner sign in</h2>
      {state==="denied"&&<p role="alert" className="notice">Unable to sign in. Check your email and password and try again.</p>}
      {state==="origin"&&<p role="alert" className="notice">The browser blocked the previous sign-in request. Open this page directly in Safari or Chrome and try again.</p>}
      {state==="revocation-unverified"&&<p role="alert" className="notice">Browser session cleared; remote sign-out could not be verified.</p>}
      {state==="signed-out"&&<p role="status">Signed out.</p>}
      <form method="post" action="/api/owner/login"><label>Email<input name="email" type="email" autoComplete="username" maxLength={254} required/></label><label>Password<input name="password" type="password" autoComplete="current-password" maxLength={1024} required/></label><button className="cta" type="submit">Sign in</button></form>
      <p className="muted">No public account registration. This is an isolated test environment only.</p></div>}
    </section></main>
}

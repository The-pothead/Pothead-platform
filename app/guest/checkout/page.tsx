import Link from "next/link";
import {cookies,headers} from "next/headers";
import SiteNav from "../../site-nav";
import Checkout from "./checkout";
import CheckoutReceipt from "./receipt";
import {previewAuth,ownerRpc} from "../../../lib/preview-api";
import {COOKIE,isOwner} from "../../../lib/owner-auth";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{checkout?:string}>}){
 const cfg=previewAuth(),host=(await headers()).get("host"),token=(await cookies()).get(COOKIE)?.value;
 const authorized=!!cfg&&host===new URL(cfg.origin).host&&await isOwner(cfg,token);
 const result=authorized&&cfg?await ownerRpc(cfg,token,"catalog"):null;
 const drops=result?.ok&&Array.isArray(result.data)?result.data:[];
 const returned=(await searchParams).checkout;
 return <main className="wrap"><SiteNav/><section className="hero"><p className="eyebrow">THE POTHEAD · PROTECTED STOREFRONT TEST</p><h1>Get baked.<br/><em>Get loaded.</em></h1><p>Choose your drop, build your bag and schedule pickup.</p><div className="notice">Sandbox only. Never enter real card details. No real orders or money.</div>{returned&&<div className="notice">Returned from checkout. We will check the saved payment against Stripe; a return alone does not confirm payment.</div>}{!authorized?<p>Sign in to the <Link href="/owner">owner portal</Link> to unlock protected storefront testing, then return here.</p>:!result?.ok?<p>Unable to load test drops. Refresh or sign in again.</p>:<><CheckoutReceipt/><Checkout drops={drops}/></>}</section><footer><Link href="/owner">Payment monitoring and refunds</Link></footer></main>;
}

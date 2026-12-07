import Link from "next/link";
import {cookies,headers} from "next/headers";
import SiteNav from "../../site-nav";
import Checkout from "./checkout";
import CheckoutReceipt from "./receipt";
import PaidGuest from "./paid-guest";
import {previewAuth,ownerRpc} from "../../../lib/preview-api";
import {COOKIE,isOwner} from "../../../lib/owner-auth";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{checkout?:string}>}){
 const cfg=previewAuth(),host=(await headers()).get("host"),token=(await cookies()).get(COOKIE)?.value;
 const authorized=!!cfg&&host===new URL(cfg.origin).host&&await isOwner(cfg,token);
 const result=authorized&&cfg?await ownerRpc(cfg,token,"catalog"):null;
 const drops=result?.ok&&Array.isArray(result.data)?result.data:[];
 const returned=(await searchParams).checkout;
 const available=!!cfg&&host===new URL(cfg.origin).host;
 return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#checkout-content">Skip to checkout</a><SiteNav checkoutPage/><section className="ph-compact-intro"><p className="eyebrow">THE POTHEAD · PROTECTED STOREFRONT TEST</p><h1>Order pickup.</h1><p>Choose your drop, review your bag and schedule pickup.</p><div className="notice">Sandbox only. Never enter real card details. No real orders or money.</div>{returned&&<div className="notice">Returned from checkout. We will check the saved payment against Stripe; a return alone does not confirm payment.</div>}</section><div id="checkout-content">{available?<PaidGuest/>:<div className="notice"><p>Protected sandbox checkout is unavailable on this address.</p>{cfg&&<Link href={new URL("/guest/checkout",cfg.origin).href} className="ph-primary">Open protected checkout</Link>}</div>}</div>{authorized&&result?.ok&&<details><summary>Owner-only legacy test checkout / receipt</summary><CheckoutReceipt/><Checkout drops={drops}/></details>}<footer className="ph-footer"><Link href="/owner">Payment monitoring and refunds</Link></footer></main></div>;
}

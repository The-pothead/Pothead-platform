import Link from "next/link";
import {cookies,headers} from "next/headers";
import SiteNav from "../../site-nav";
import Checkout from "./checkout";
import CheckoutReceipt from "./receipt";
import PaidGuest from "./paid-guest";
import {previewAuth,ownerRpc} from "../../../lib/preview-api";
import {COOKIE,isOwner} from "../../../lib/owner-auth";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{checkout?:string;view?:string}>}){
 const params=await searchParams,orderView=params.view==="order",diagnostics=params.view==="diagnostics";
 const cfg=previewAuth(),host=(await headers()).get("host"),token=(await cookies()).get(COOKIE)?.value;
 const authorized=!!cfg&&host===new URL(cfg.origin).host&&await isOwner(cfg,token);
 const result=diagnostics&&authorized&&cfg?await ownerRpc(cfg,token,"catalog"):null;
 const drops=result?.ok&&Array.isArray(result.data)?result.data:[];
 const returned=params.checkout;
 const available=!!cfg&&host===new URL(cfg.origin).host;
 return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#checkout-content">Skip to checkout</a><SiteNav checkoutPage orderView={orderView}/><section className="ph-compact-intro"><p className="eyebrow">THE POTHEAD · CURBSIDE PICKUP</p><h1>{orderView?"My order.":"Order pickup."}</h1><p>{orderView?"View your receipt, order status and pickup details.":"Choose your drop, review your bag and schedule pickup."}</p><p className="ph-test-note">Preview · Use fictional details and test cards only. No real charges.</p>{returned&&<div className="notice">Returned from checkout. We will check the saved payment against Stripe; a return alone does not confirm payment.</div>}</section><div id="checkout-content">{available?<PaidGuest key={orderView?"order":"checkout"} orderView={orderView}/>:<div className="notice"><p>Protected sandbox checkout is unavailable on this address.</p>{cfg&&<Link href={new URL("/guest/checkout",cfg.origin).href} className="ph-primary">Open protected checkout</Link>}</div>}</div>{authorized&&result?.ok&&<details><summary>Owner diagnostics: legacy checkout / receipt</summary><CheckoutReceipt/><Checkout drops={drops}/></details>}<footer className="ph-footer"><span>THE POTHEAD · Get Baked. Get Loaded.</span><Link href="/owner">Owner access</Link></footer></main></div>;
}

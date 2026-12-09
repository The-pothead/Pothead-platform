import Link from "next/link";
import SiteNav from "../site-nav";
import GuestCheckout from "./guest-checkout";
import {previewAuth} from "../../lib/preview-api";
export const dynamic="force-dynamic";
export default function Page(){const cfg=previewAuth();return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#legacy-checkout-heading">Skip to guest checkout</a><SiteNav checkoutPage/><section className="hero"><p className="eyebrow">PRIVATE CLOUD ALPHA</p><h1 id="legacy-checkout-heading" tabIndex={-1}>Guest checkout.</h1><p className="ph-test-note">Fictional orders only · no payment.</p>{cfg&&<p><Link href="/guest/checkout">Protected storefront payment test</Link></p>}{cfg?<GuestCheckout/>:<p>Guest testing is not enabled.</p>}</section></main></div>}

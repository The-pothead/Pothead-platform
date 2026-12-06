import Link from "next/link";
import SiteNav from "../site-nav";
import GuestCheckout from "./guest-checkout";
import {previewAuth} from "../../lib/preview-api";
export const dynamic="force-dynamic";
export default function Page(){const cfg=previewAuth();return <main className="wrap"><SiteNav/><section className="hero"><p className="eyebrow">PRIVATE CLOUD ALPHA</p><h1>Guest checkout.</h1><div className="notice">Fictional test orders only. No customer account, contact information or payment required.</div>{cfg&&<p><Link href="/guest/checkout">Protected storefront payment test</Link></p>}{cfg?<GuestCheckout/>:<p>Guest testing is not enabled.</p>}</section></main>}

import Link from "next/link";
import type {Metadata} from "next";
import {headers} from "next/headers";
import SiteNav from "../../site-nav";
import {previewAuth} from "../../../lib/preview-api";
import RecoverReceipt from "./recover-receipt";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Find your order | The Pothead",robots:{index:false,follow:false},referrer:"no-referrer"};
export default async function RecoveryPage(){
 const cfg=previewAuth(),canonical=!!cfg&&(await headers()).get("host")===new URL(cfg.origin).host;
 return <div className="storefront-shell"><main className="wrap"><SiteNav checkoutPage orderView/><section className="ph-compact-intro"><p className="eyebrow">THE POTHEAD · ORDER RECOVERY</p><h1>Find your order.</h1><p>View a receipt securely without creating an account.</p><p className="ph-test-note">Preview · Recovery email delivery is not enabled.</p></section><div className="ph-order-layout"><section className="checkout">{canonical?<RecoverReceipt/>:<p>Open the original recovery link on the protected preview address. No recovery token has been submitted.</p>}<Link className="ph-secondary" href="/guest/checkout?view=order">Back to My order</Link></section></div><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

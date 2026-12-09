import Link from "next/link";
import type {Metadata} from "next";
import {headers} from "next/headers";
import SiteNav from "../../site-nav";
import {MascotPortrait} from "../../brand-art";
import {previewAuth} from "../../../lib/preview-api";
import RecoverReceipt from "./recover-receipt";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Find your order | The Pothead",robots:{index:false,follow:false},referrer:"no-referrer"};
export default async function RecoveryPage(){
 const cfg=previewAuth(),canonical=!!cfg&&(await headers()).get("host")===new URL(cfg.origin).host;
 return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#legacy-recover-heading">Skip to recovery</a><SiteNav checkoutPage orderView/><section className="ph-compact-intro"><p className="eyebrow">THE POTHEAD · ORDER RECOVERY</p><div className="ph-section-lockup"><h1 id="legacy-recover-heading" tabIndex={-1}>Find your order.</h1><MascotPortrait rotation={3}/></div><p className="ph-test-note">Test mode · Recovery emails disabled.</p></section><div className="ph-order-layout"><section className="checkout">{canonical?<RecoverReceipt/>:<p>Open the original recovery link on the protected preview address. No recovery token has been submitted.</p>}<Link className="ph-secondary" href="/guest/checkout?view=order">Back to My order</Link></section></div><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

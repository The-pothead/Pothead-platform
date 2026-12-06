import Link from "next/link";
import {previewAuth} from "../lib/preview-api";
import SiteNav from "./site-nav";
import Demo from "./storefront";

export const dynamic="force-dynamic";
export default function Home(){
 return <main className="wrap">
  <SiteNav/>
  <section className="hero">
   <p className="eyebrow">LIMITED RELEASE · EAST TEXAS</p>
   <h1>Get baked.<br/><em>Get loaded.</em></h1>
   <p>Six signature loaded potatoes. Small batches. Scheduled pickup.</p>
   <div className="notice">Prototype only. No real sales, contact details, or payment information accepted.</div>
  </section>
  {previewAuth()&&<div className="notice"><Link href="/guest" style={{textDecoration:"underline"}}>Guest checkout test (requires a test pass)</Link> · <Link href="/guest/checkout" style={{textDecoration:"underline"}}>Protected storefront payment test</Link></div>}
  <div id="order"><Demo/></div>
  <footer>THE POTHEAD · v0.2 cloud alpha · Ordering closed</footer>
 </main>;
}

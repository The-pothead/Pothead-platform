import Link from "next/link";
import {previewAuth} from "../lib/preview-api";
import SiteNav from "./site-nav";
import Demo from "./storefront";

export const dynamic="force-dynamic";
export default function Home(){
 const preview=previewAuth();
 return <div className="storefront-shell"><main className="wrap">
  <a className="ph-skip" href="#order">Skip to sample ordering</a>
  <SiteNav/>
  <section className="ph-hero" aria-labelledby="brand-headline">
   <div><p className="eyebrow">LIMITED DROPS · EAST TEXAS</p>
    <h1 id="brand-headline">Get baked.<span>Get loaded.</span></h1>
    <p className="ph-hero-copy">Fully loaded baked potatoes. Small batches, big flavor, and scheduled curbside pickup.</p>
    <div className="ph-actions"><Link className="ph-primary" href={preview?new URL("/guest/checkout",preview.origin).href:"#order"}>{preview?"Start test order":"Explore sample ordering"}</Link><a className="ph-secondary" href="#how-it-works">How it works</a></div>
   </div>
   <div className="ph-sunset" aria-hidden="true"><div className="ph-sunset-mark"><small>The</small>Pothead</div><p className="ph-sunset-caption">GET BAKED. GET LOADED.</p></div>
  </section>
  <div className="notice ph-preview-strip">Prototype only. No real sales, contact details, or payment information accepted.</div>
  <section id="how-it-works" aria-label="How ordering works" className="ph-how">
   <article><span className="ph-step">01 / PICK A DROP</span><strong>Limited batches</strong><p>Choose an available release and a pickup interval.</p></article>
   <article><span className="ph-step">02 / GET LOADED</span><strong>Choose your potatoes</strong><p>Review your bag before heading to checkout.</p></article>
   <article><span className="ph-step">03 / PULL UP</span><strong>Curbside pickup</strong><p>Provide your vehicle details so we can identify your order.</p></article>
  </section>
  {preview&&<div className="notice"><Link href={new URL("/guest/checkout",preview.origin).href}>Recover a saved test order</Link> · <Link href={new URL("/guest",preview.origin).href}>Fictional guest order test</Link></div>}
  <div id="order">{preview?<details className="ph-demo-disclosure"><summary>Explore the non-payment sample ordering demo</summary><Demo/></details>:<Demo/>}</div>
  <footer className="ph-footer"><strong>THE POTHEAD · Get Baked. Get Loaded.</strong><span>Development preview · Ordering closed</span></footer>
 </main></div>;
}

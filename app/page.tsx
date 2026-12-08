import Link from "next/link";
import {redirect} from "next/navigation";
import {previewAuth} from "../lib/preview-api";
import SiteNav from "./site-nav";
import Demo from "./storefront";

export const dynamic="force-dynamic";
export default function Home(){
 const preview=previewAuth();
 // Public domain is an entry point, never a path into the preview database.
 if(process.env.VERCEL_ENV==="production")return <div className="storefront-shell"><main className="wrap">
  <a className="ph-skip" href="#order">Skip to ordering</a><SiteNav/>
  <section className="ph-hero" aria-labelledby="brand-headline"><div><p className="eyebrow">LIMITED DROPS · EAST TEXAS</p><h1 id="brand-headline">Get baked.<span>Get loaded.</span></h1><p className="ph-hero-copy">Fully loaded baked potatoes. Small batches, big flavor, and scheduled curbside pickup.</p><div className="ph-actions"><a className="ph-primary" href="#menu">Explore the menu</a><a className="ph-secondary" href="#how-it-works">How pickup works</a></div></div><div className="ph-sunset" aria-hidden="true"><div className="ph-sunset-mark"><small>The</small>Pothead</div><p className="ph-sunset-caption">GET BAKED. GET LOADED.</p></div></section>
  <section id="order" className="checkout"><h2>Online ordering</h2><p>No public drops are available to order at this time.</p><p><Link href="/guest/checkout">Protected test storefront</Link> · <Link href="/guest/checkout?view=order">Test order status</Link></p></section>
  <section id="menu" className="checkout"><h2>The signatures</h2><div className="menu">{["The Po-Taco","The Classic","The Pot of Gold","The Pothead","The Hangover","The Hotbox"].map(name=><article className="item" key={name}><h3>{name}</h3></article>)}</div></section>
  <section id="how-it-works" aria-label="How ordering works" className="ph-how"><article><span className="ph-step">01 / PICK A DROP</span><strong>Limited batches</strong><p>Choose an available release.</p></article><article><span className="ph-step">02 / GET LOADED</span><strong>Choose your potatoes</strong><p>Review your bag and schedule pickup.</p></article><article><span className="ph-step">03 / PULL UP</span><strong>Curbside pickup</strong><p>Provide vehicle details so we can identify your order.</p></article></section>
  <footer className="ph-footer"><strong>THE POTHEAD · Get Baked. Get Loaded.</strong><Link href="/owner">Owner access</Link></footer>
 </main></div>;
 if(preview)redirect(new URL("/guest/checkout",preview.origin).href);
 return <div className="storefront-shell"><main className="wrap">
  <a className="ph-skip" href="#order">Skip to ordering</a>
  <SiteNav/>
  <section className="ph-hero" aria-labelledby="brand-headline">
   <div><p className="eyebrow">LIMITED DROPS · EAST TEXAS</p>
    <h1 id="brand-headline">Get baked.<span>Get loaded.</span></h1>
    <p className="ph-hero-copy">Fully loaded baked potatoes. Small batches, big flavor, and scheduled curbside pickup.</p>
    <div className="ph-actions"><Link className="ph-primary" href="#order">Explore sample ordering</Link><a className="ph-secondary" href="#how-it-works">How it works</a></div>
   </div>
   <div className="ph-sunset" aria-hidden="true"><div className="ph-sunset-mark"><small>The</small>Pothead</div><p className="ph-sunset-caption">GET BAKED. GET LOADED.</p></div>
  </section>
  <div className="ph-test-note ph-preview-strip">Prototype only. No real sales, contact details, or payment information accepted.</div>
  <section id="how-it-works" aria-label="How ordering works" className="ph-how">
   <article><span className="ph-step">01 / PICK A DROP</span><strong>Limited batches</strong><p>Choose an available release and a pickup interval.</p></article>
   <article><span className="ph-step">02 / GET LOADED</span><strong>Choose your potatoes</strong><p>Review your bag before heading to checkout.</p></article>
   <article><span className="ph-step">03 / PULL UP</span><strong>Curbside pickup</strong><p>Provide your vehicle details so we can identify your order.</p></article>
  </section>
  <div id="order"><Demo/></div>
  <footer className="ph-footer"><strong>THE POTHEAD · Get Baked. Get Loaded.</strong><Link href="/owner">Owner access</Link></footer>
 </main></div>;
}

import Link from "next/link";
import {redirect} from "next/navigation";
import {headers} from "next/headers";
import BrandHome from "./brand-home";
import {publishedBrand} from "../lib/brand-content-server";
import {publishedDrops} from "../lib/drop-discovery-server";
import {publishedExperimentArchive} from "../lib/experiment-archive-server";
import {customerCheckoutConfig} from "../lib/customer-checkout-transport";
import {previewAuth} from "../lib/preview-api";
import SiteNav from "./site-nav";
import {ComicArt,CrewStrip,FoundingCrew,ComicBeat} from "./brand-art";
import Demo from "./storefront";

export const dynamic="force-dynamic";
export default async function Home(){
 const preview=previewAuth();
 // Public domain is an entry point, never a path into the preview database.
 if(process.env.VERCEL_ENV==="production")return <div className="storefront-shell"><main className="wrap">
  <a className="ph-skip" href="#order">Skip to ordering</a><SiteNav/>
  <div className="ph-issue-masthead"><span>THE POTHEAD / EAST TEXAS</span><span>VOL. 01 · THE FOUNDING CREW</span></div><section className="ph-hero ph-cover" aria-labelledby="brand-headline"><div><p className="eyebrow">LIMITED DROPS · EAST TEXAS</p><h1 id="brand-headline">Get baked.<span>Get loaded.</span></h1><p className="ph-hero-copy">Loaded baked potatoes. Small batches. Big flavor.</p><div className="ph-actions"><Link className="ph-primary" href="/guest/checkout">Order pickup <span aria-hidden="true">→</span></Link><a className="ph-secondary" href="#menu">Explore the menu</a></div></div><div className="ph-hero-art ph-comic-hero"><span className="ph-comic-number">01</span><span className="ph-cover-sticker" aria-hidden="true">100%<br/>LOADED</span><ComicArt character="main" hero/><span className="ph-comic-caption">A little weird. A lot loaded.</span></div></section>
  <section id="order" className="checkout ph-home-order"><h2>Online ordering</h2><p>No public drops are available to order at this time.</p><p><Link href="/guest/checkout">Protected test storefront</Link> · <Link href="/guest/checkout?view=order">Test order status</Link></p></section>
  <section id="menu" className="checkout ph-home-menu"><h2>The signatures</h2><div className="menu">{["The Po-Taco","The Classic","The Pot of Gold","The Pothead","The Hangover","The Hotbox"].map(name=><article className="item" key={name}><h3>{name}</h3></article>)}</div></section>
  <div className="ph-chapter-heading" id="how-it-works"><span className="ph-chapter-kicker">THE PICKUP STORY / 02–04</span><h2>From drop to curb.</h2></div><section aria-label="How ordering works" className="ph-comic-how"><div className="ph-comic-panel ph-scroll-panel"><ComicBeat character="detective" caption="On the case." number="02"/><article><span className="ph-step">PICK A DROP</span><strong>Limited batches</strong><p>Choose an available release.</p></article></div><div className="ph-comic-panel ph-scroll-panel"><ComicBeat character="diner" caption="Stack it up." number="03"/><article><span className="ph-step">GET LOADED</span><strong>Choose your potatoes</strong><p>Review your bag and schedule pickup.</p></article></div><div className="ph-comic-panel ph-scroll-panel"><ComicBeat character="cowboy" caption="See you curbside." number="04"/><article><span className="ph-step">PULL UP</span><strong>Curbside pickup</strong><p>Provide vehicle details so we can identify your order.</p></article></div></section>
  <CrewStrip/><div className="ph-comic-finale ph-scroll-panel"><FoundingCrew/></div><footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><Link href="/owner">Owner access</Link></footer>
 </main></div>;
 if(preview){
  if((await headers()).get("host")!==new URL(preview.origin).host)redirect(preview.origin);
  const customer=customerCheckoutConfig();
  const host=(await headers()).get("host");
  const [records,discovery,archive]=await Promise.all([publishedBrand(host),publishedDrops(host),publishedExperimentArchive(host)]);
  return <BrandHome orderingEnabled={customer?.enabled===true} recoveryAvailable={!!customer} records={records} discovery={discovery} archive={archive}/>;
 }
 return <div className="storefront-shell"><main className="wrap">
  <a className="ph-skip" href="#order">Skip to ordering</a>
  <SiteNav/>
  <div className="ph-issue-masthead"><span>THE POTHEAD / EAST TEXAS</span><span>VOL. 01 · THE FOUNDING CREW</span></div><section className="ph-hero ph-cover" aria-labelledby="brand-headline">
   <div><p className="eyebrow">LIMITED DROPS · EAST TEXAS</p>
    <h1 id="brand-headline">Get baked.<span>Get loaded.</span></h1>
    <p className="ph-hero-copy">Fully loaded baked potatoes. Small batches, big flavor, and scheduled curbside pickup.</p>
    <div className="ph-actions"><Link className="ph-primary" href="#order">Explore sample ordering</Link><a className="ph-secondary" href="#how-it-works">How it works</a></div>
   </div>
   <div className="ph-hero-art ph-comic-hero"><span className="ph-comic-number">01</span><span className="ph-cover-sticker" aria-hidden="true">100%<br/>LOADED</span><ComicArt character="main" hero/><span className="ph-comic-caption">A little weird. A lot loaded.</span></div>
  </section>
  <div className="ph-test-note ph-preview-strip">Prototype only. No real sales, contact details, or payment information accepted.</div>
  <div className="ph-chapter-heading" id="how-it-works"><span className="ph-chapter-kicker">THE PICKUP STORY / 02–04</span><h2>From drop to curb.</h2></div><section aria-label="How ordering works" className="ph-comic-how"><div className="ph-comic-panel ph-scroll-panel"><ComicBeat character="detective" caption="On the case." number="02"/>
   <article><span className="ph-step">PICK A DROP</span><strong>Limited batches</strong><p>Choose an available release and a pickup interval.</p></article></div>
   <div className="ph-comic-panel ph-scroll-panel"><ComicBeat character="diner" caption="Stack it up." number="03"/><article><span className="ph-step">GET LOADED</span><strong>Choose your potatoes</strong><p>Review your bag before heading to checkout.</p></article></div>
   <div className="ph-comic-panel ph-scroll-panel"><ComicBeat character="cowboy" caption="See you curbside." number="04"/><article><span className="ph-step">PULL UP</span><strong>Curbside pickup</strong><p>Provide your vehicle details so we can identify your order.</p></article></div>
  </section>
  <div id="order"><Demo/></div>
  <CrewStrip/><div className="ph-comic-finale ph-scroll-panel"><FoundingCrew/></div><footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><Link href="/owner">Owner access</Link></footer>
 </main></div>;
}

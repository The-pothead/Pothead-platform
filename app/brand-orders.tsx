import Link from "next/link";
import {ExploreNav} from "./explore-nav";
import {CharacterArt,CharacterSpeech} from "./brand-art";
import {publishedProfile,type PublicBrandRecord} from "../lib/brand-content";
import type {Discovery} from "../lib/drop-discovery";

export default function BrandOrders({recoveryAvailable=false,legacyAvailable=false,discovery={state:"disabled",drops:[]},records=[]}:{recoveryAvailable?:boolean;legacyAvailable?:boolean;discovery?:Discovery;records?:PublicBrandRecord[]}){
 const open=discovery.state==="ready"?discovery.drops.filter(d=>d.state==="open"):[];
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-orders-hub">
  <a className="ph-skip" href="#order-hub-content">Skip to my order</a><ExploreNav page="orders" openDropIds={open.map(d=>d.id)}/>
  <header className="ph-orders-hero" id="order-hub-content" tabIndex={-1}><div><p className="eyebrow">BETTY BAKER / BETTY’S COUNTER</p><h1>My order.</h1><p>Pick up where you left off, check your pickup status, or find a saved receipt.</p><small>Online ordering opens at launch.</small></div><div className="ph-orders-betty"><CharacterArt id="betty-baker"/><CharacterSpeech id="betty-baker">{publishedProfile(records,"betty-baker").phrase}</CharacterSpeech></div></header>
  <section className="ph-orders-hub-actions" aria-label="Order services">
   {recoveryAvailable?<><article className="ph-orders-hub-card ph-orders-hub-primary"><p className="eyebrow">01 / YOUR CURRENT ORDER</p><h2>Track or resume.</h2><p>Find the latest checkout associated with this browser. Resume an unfinished checkout or view the verified status of a paid order.</p><Link className="ph-primary" href="/checkout">Find my order <span aria-hidden="true">→</span></Link><small>No new order or payment is created just by opening your checkout.</small></article>
   <article className="ph-orders-hub-card"><p className="eyebrow">02 / RECEIPTS</p><h2>Find a saved receipt.</h2><p>Open your saved receipt in this browser, or recover it using your private receipt recovery code.</p><Link className="ph-secondary" href="/checkout/receipt">Open saved receipt <span aria-hidden="true">→</span></Link><small>Keep recovery codes private. Access expires.</small></article></>:<article className="ph-orders-hub-card"><h2>Order tracking coming soon.</h2><p>When public ordering opens, this is where you’ll find your order status and saved receipts. No public orders are being accepted yet.</p></article>}
   <article className="ph-orders-hub-card ph-orders-hub-start"><div><p className="eyebrow">HUNGRY?</p><h2>Start something loaded.</h2><p>Explore the menu while we prepare for our first public drop.</p></div><div className="ph-actions"><Link className="ph-primary" href="/drops">Find a drop</Link><Link className="ph-secondary" href="/menu">Browse menu</Link></div></article>
  </section>
  {legacyAvailable&&<details className="ph-orders-legacy"><summary>Earlier test orders</summary><p>Orders made through the previous sandbox checkout are separate from the current order service.</p><Link className="ph-secondary" href="/guest/checkout?view=order">Open earlier test orders</Link></details>}
  <footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><Link href="/explore#betty-baker">Meet Betty Baker</Link></footer>
 </main></div>;
}

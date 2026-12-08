import Link from "next/link";
import {CharacterArt,CharacterSpeech} from "./brand-art";
import {ExploreNav} from "./explore-nav";
import {CHARACTER_BY_ID} from "../lib/characters";
import {RECIPES,dollars} from "../lib/menu-v2";
import {promotionsAt,publishedProfile,type PublicBrandRecord,type Placement} from "../lib/brand-content";
function Campaigns({records,placement}:{records:PublicBrandRecord[];placement:Placement}){const items=promotionsAt(records,placement);if(!items.length)return null;return <div className="ph-campaign-list">{items.map(p=><article className="ph-campaign" key={p.key}><CharacterArt id={p.character}/><div><h3>{p.title}</h3><p>{p.body}</p></div></article>)}</div>;}

// Presentation-only homepage; never discover orderability from fixture menu items.
// A verified published-drop projection will replace the unavailable state in PH-053D.
export default function BrandHome({orderingEnabled=false,recoveryAvailable=false,records=[]}:{orderingEnabled?:boolean;recoveryAvailable?:boolean;records?:PublicBrandRecord[]}){
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-brand-home">
  <a className="ph-skip" href="#brand-headline">Skip to main content</a><ExploreNav page="home"/>
  <div className="ph-issue-masthead"><span>EAST TEXAS · THE POTHEAD</span><span>VOL. 01 / THE FOUNDING CREW</span></div>
  <section className="ph-hero ph-cover ph-brand-cover" aria-labelledby="brand-headline">
   <div><p className="eyebrow">LOADED BAKED POTATOES</p><h1 id="brand-headline">Get baked.{" "}<span>Get loaded.</span></h1><p className="ph-hero-copy">Small batches. Big flavor. Questionable personalities.</p><div className="ph-actions"><Link className="ph-primary" href="/menu">Explore the menu <span aria-hidden="true">→</span></Link><a className="ph-secondary" href="#drops">Pickup drops</a></div></div>
   <div className="ph-hero-art ph-comic-hero"><span className="ph-comic-number">01</span><CharacterArt id="bud" hero/><CharacterSpeech id="bud">{publishedProfile(records,"bud").phrase}</CharacterSpeech></div>
  </section>
  <Campaigns records={records} placement="homepage"/>
  <section id="drops" className="ph-home-drop" aria-labelledby="drop-heading">
   <div className="ph-home-drop-copy"><p className="eyebrow">THE TATER TERRITORY</p><h2 id="drop-heading">Pickup drops.</h2><p className="ph-drop-state">{orderingEnabled?"Choose a drop using its release link.":"New customer ordering is not open."}</p><p>Pick your potato, choose a pickup window, and we’ll meet you curbside.</p><Link className="ph-secondary" href="/menu">Browse the menu preview</Link></div>
   <div className="ph-home-drop-art"><CharacterArt id="buck-russet"/><CharacterSpeech id="buck-russet">See you curbside.</CharacterSpeech></div>
  </section>
  <Campaigns records={records} placement="drop_announcement"/>
  <section className="ph-home-signatures" aria-labelledby="signature-heading">
   <div className="ph-home-section-head"><div><p className="eyebrow">THE MENU</p><h2 id="signature-heading">The signatures.</h2></div><Link className="ph-secondary" href="/menu">Full menu <span aria-hidden="true">→</span></Link></div>
   <div className="ph-home-signature-grid">{RECIPES.filter(r=>r.key!=="build_your_own").map(r=><article key={r.key}><h3>{r.label}</h3><p>{dollars(r.priceCents)} <small>base price</small></p></article>)}</div>
  </section>
  <Campaigns records={records} placement="dessert"/>
  <section id="explore" className="ph-universe" aria-labelledby="universe-heading">
   <div className="ph-home-section-head"><div><p className="eyebrow">BEHIND THE SPUDS</p><h2 id="universe-heading">Explore the universe.</h2></div></div>
   <div className="ph-universe-grid">
    <article id="spud-lab" className="ph-universe-panel ph-universe-lab"><div className="ph-universe-illustration"><CharacterArt id="dr-mash"/><span className="ph-panel-index" aria-hidden="true">02</span></div><div className="ph-universe-copy"><p className="eyebrow">DR. MASH’S LABORATORY</p><h3>{CHARACTER_BY_ID["dr-mash"].experience}</h3><p>{publishedProfile(records,"dr-mash").phrase}</p><p className="ph-universe-status">No experiments announced yet.</p></div></article>
    <article id="secret-stash" className="ph-universe-panel ph-universe-stash"><div className="ph-universe-illustration"><CharacterArt id="spudnik"/><span className="ph-panel-index" aria-hidden="true">03</span></div><div className="ph-universe-copy"><p className="eyebrow">SPUDNIK’S CASE FILES</p><h3>{CHARACTER_BY_ID.spudnik.experience}</h3><p>{publishedProfile(records,"spudnik").phrase}</p>{promotionsAt(records,"secret_stash").length?<Campaigns records={records} placement="secret_stash"/>:<p className="ph-universe-status">No new teasers yet.</p>}</div></article>
    <article className="ph-universe-panel ph-universe-crew"><div className="ph-universe-copy"><p className="eyebrow">THE POTATO PATCH</p><h3>Meet the Crew.</h3><p>Seven spuds. Seven personalities.</p><Link className="ph-primary" href="/crew">Meet the Crew <span aria-hidden="true">→</span></Link></div><div className="ph-universe-duo"><CharacterArt id="sunny-sprout"/><CharacterArt id="grumpy-gus"/></div></article>
   </div>
  </section>
  <Campaigns records={records} placement="appreciation"/>
  <section id="orders" className="ph-home-orders" aria-labelledby="order-heading"><div><p className="eyebrow">BETTY’S COUNTER</p><h2 id="order-heading">My order.</h2><p>Find your order status or saved receipt.</p><div className="ph-actions">{recoveryAvailable&&<><Link className="ph-primary" href="/checkout">My checkout</Link><Link className="ph-secondary" href="/checkout/receipt">Saved receipt</Link></>}<Link className="ph-secondary" href="/guest/checkout?view=order">Previous orders</Link></div></div><CharacterArt id="betty-baker"/></section>
  <footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><div className="ph-home-footer-links"><Link href="/guest/checkout">Existing test checkout</Link><Link href="/owner">Owner access</Link></div></footer>
 </main></div>;
}

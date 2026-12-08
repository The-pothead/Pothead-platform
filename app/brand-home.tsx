import Link from "next/link";
import {CharacterArt,CharacterSpeech} from "./brand-art";
import {ExploreNav} from "./explore-nav";
import {CHARACTER_BY_ID} from "../lib/characters";
import {RECIPES,dollars,experimentLabel} from "../lib/menu-v2";
import {dropMenuHref,type Discovery} from "../lib/drop-discovery";
const day=(v:string)=>new Date(v).toLocaleString("en-US",{timeZone:"America/Chicago",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
function DropCards({discovery}:{discovery:Discovery}){return <div className="ph-release-list">{discovery.drops.map(d=><article className="ph-release-card" key={d.id}><h3>{d.label}</h3><p>{d.location}</p><p>{day(d.pickupStart)} – {day(d.pickupEnd)} CT</p><p className="ph-release-status">{d.state==="sold_out"?"Sold out":d.state==="no_pickup"?"No pickup windows available":"Ordering open · closes "+day(d.salesClose)+" CT"}</p>{d.state==="open"&&<Link className="ph-primary" href={dropMenuHref(d.id)}>View drop menu <span aria-hidden="true">→</span></Link>}</article>)}</div>;}
function LabReleases({discovery}:{discovery:Discovery}){const entries=discovery.drops.flatMap(d=>d.experiments.map(e=>({d,e})));return entries.length?<div className="ph-release-list">{entries.map(({d,e})=><article key={d.id+":"+e.key} className="ph-release-card"><p className="eyebrow">{experimentLabel(e.number)}</p><h4>{e.label}</h4>{e.description&&<p>{e.description}</p>}<p><strong>{dollars(e.priceCents)}</strong> · {d.label}</p><p>{day(d.pickupStart)} CT</p>{e.soldOut?<p className="ph-release-status">Sold out</p>:d.state==="open"?<Link className="ph-secondary" href={dropMenuHref(d.id,true)}>Explore this release <span aria-hidden="true">→</span></Link>:<p className="ph-release-status">No pickup windows available</p>}</article>)}</div>:<p className="ph-universe-status">No experiments announced yet.</p>;}
import {promotionsAt,publishedProfile,type PublicBrandRecord,type Placement} from "../lib/brand-content";
function Campaigns({records,placement}:{records:PublicBrandRecord[];placement:Placement}){const items=promotionsAt(records,placement);if(!items.length)return null;return <div className="ph-campaign-list">{items.map(p=><article className="ph-campaign" key={p.key}><CharacterArt id={p.character}/><div><h3>{p.title}</h3><p>{p.body}</p></div></article>)}</div>;}

// Presentation-only homepage; never discover orderability from fixture menu items.
// Verified published releases are supplied by the server; no demo fallback for availability.
export default function BrandHome({orderingEnabled=false,recoveryAvailable=false,records=[],discovery={state:orderingEnabled?"unavailable":"disabled",drops:[]}}:{orderingEnabled?:boolean;recoveryAvailable?:boolean;records?:PublicBrandRecord[];discovery?:Discovery}){
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-brand-home">
  <a className="ph-skip" href="#brand-headline">Skip to main content</a><ExploreNav page="home" orderOpen={discovery.drops.some(d=>d.state==="open")}/>
  <div className="ph-issue-masthead"><span>EAST TEXAS · THE POTHEAD</span><span>VOL. 01 / THE FOUNDING CREW</span></div><p className="ph-discovery-preview">Preview storefront · no real sales.</p>
  <section className="ph-hero ph-cover ph-brand-cover" aria-labelledby="brand-headline">
   <div><p className="eyebrow">LOADED BAKED POTATOES</p><h1 id="brand-headline" tabIndex={-1}>Get baked.{" "}<span>Get loaded.</span></h1><p className="ph-hero-copy">Small batches. Big flavor. Questionable personalities.</p><div className="ph-actions">{discovery.drops.some(d=>d.state==="open")?<><a className="ph-primary" href="#drops">Order pickup <span aria-hidden="true">→</span></a><Link className="ph-secondary" href="/menu">Menu preview</Link></>:<><Link className="ph-primary" href="/menu">Explore the menu preview <span aria-hidden="true">→</span></Link><a className="ph-secondary" href="#drops">Pickup drops</a></>}</div></div>
   <div className="ph-hero-art ph-comic-hero"><span className="ph-comic-number">01</span><CharacterArt id="bud" hero/><CharacterSpeech id="bud">{publishedProfile(records,"bud").phrase}</CharacterSpeech></div>
  </section>
  <Campaigns records={records} placement="homepage"/>
  <section id="drops" tabIndex={-1} className="ph-home-drop" aria-labelledby="drop-heading">
   <div className="ph-home-drop-copy"><p className="eyebrow">THE TATER TERRITORY</p><h2 id="drop-heading">Pickup drops.</h2>{discovery.drops.length?<DropCards discovery={discovery}/>:<p className="ph-drop-state">{discovery.state==="disabled"?"New customer ordering is not open.":discovery.state==="unavailable"?"Drop availability could not be checked. Please refresh.":"No pickup drops are currently open."}</p>}<p>Pick your potato, choose a pickup window, and we’ll meet you curbside.</p><Link className="ph-secondary" href="/menu">Browse the menu preview</Link></div>
   <div className="ph-home-drop-art"><CharacterArt id="buck-russet"/><CharacterSpeech id="buck-russet">See you curbside.</CharacterSpeech></div>
  </section>
  <Campaigns records={records} placement="drop_announcement"/>
  <section className="ph-home-signatures" aria-labelledby="signature-heading">
   <div className="ph-home-section-head"><div><p className="eyebrow">THE MENU</p><h2 id="signature-heading">The signatures.</h2><p className="muted">Menu preview · check your drop for its current menu and prices.</p></div><Link className="ph-secondary" href="/menu">Full menu preview <span aria-hidden="true">→</span></Link></div>
   <div className="ph-home-signature-grid">{RECIPES.filter(r=>r.key!=="build_your_own").map(r=><article key={r.key}><h3>{r.label}</h3><p>{dollars(r.priceCents)} <small>base price</small></p></article>)}</div>
  </section>
  <Campaigns records={records} placement="dessert"/>
  <section id="explore" tabIndex={-1} className="ph-universe" aria-labelledby="universe-heading">
   <div className="ph-home-section-head"><div><p className="eyebrow">BEHIND THE SPUDS</p><h2 id="universe-heading">Explore the universe.</h2></div></div>
   <div className="ph-universe-grid">
    <article id="spud-lab" tabIndex={-1} className="ph-universe-panel ph-universe-lab"><div className="ph-universe-illustration"><CharacterArt id="dr-mash"/><span className="ph-panel-index" aria-hidden="true">02</span></div><div className="ph-universe-copy"><p className="eyebrow">DR. MASH’S LABORATORY</p><h3>{CHARACTER_BY_ID["dr-mash"].experience}</h3><p>{publishedProfile(records,"dr-mash").phrase}</p><LabReleases discovery={discovery}/></div></article>
    <article id="secret-stash" tabIndex={-1} className="ph-universe-panel ph-universe-stash"><div className="ph-universe-illustration"><CharacterArt id="spudnik"/><span className="ph-panel-index" aria-hidden="true">03</span></div><div className="ph-universe-copy"><p className="eyebrow">SPUDNIK’S CASE FILES</p><h3>{CHARACTER_BY_ID.spudnik.experience}</h3><p>{publishedProfile(records,"spudnik").phrase}</p>{promotionsAt(records,"secret_stash").length?<Campaigns records={records} placement="secret_stash"/>:<p className="ph-universe-status">No new teasers yet.</p>}</div></article>
    <article className="ph-universe-panel ph-universe-crew"><div className="ph-universe-copy"><p className="eyebrow">THE POTATO PATCH</p><h3>Meet the Crew.</h3><p>Seven spuds. Seven personalities.</p><Link className="ph-primary" href="/crew">Meet the Crew <span aria-hidden="true">→</span></Link></div><div className="ph-universe-duo"><CharacterArt id="sunny-sprout"/><CharacterArt id="grumpy-gus"/></div></article>
   </div>
  </section>
  <Campaigns records={records} placement="appreciation"/>
  <section id="orders" tabIndex={-1} className="ph-home-orders" aria-labelledby="order-heading"><div><p className="eyebrow">BETTY’S COUNTER</p><h2 id="order-heading">My order.</h2><p>Find your order status or saved receipt.</p><div className="ph-actions">{recoveryAvailable&&<><Link className="ph-primary" href="/checkout">My checkout</Link><Link className="ph-secondary" href="/checkout/receipt">Saved receipt</Link></>}<Link className="ph-secondary" href="/guest/checkout?view=order">Previous orders</Link></div></div><CharacterArt id="betty-baker"/></section>
  <footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><div className="ph-home-footer-links"><Link href="/guest/checkout">Existing test checkout</Link><Link href="/owner">Owner access</Link></div></footer>
 </main></div>;
}

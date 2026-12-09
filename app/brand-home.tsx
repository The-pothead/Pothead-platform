import Link from "next/link";
import Image from "next/image";
import {potOfGoldMedia,recipeProductPhoto} from "../lib/product-media";
import ProductPhotoFrame from "./product-photo-frame";
import {CharacterArt,CharacterSpeech} from "./brand-art";
import {ExploreNav} from "./explore-nav";
import BudWelcome from "./bud-welcome";
import {RECIPES,TOPPINGS,dollars} from "../lib/menu-v2";
import {dropMenuHref,type Discovery} from "../lib/drop-discovery";
import type {ExperimentArchive} from "../lib/experiment-archive";
import {publishedProfile,type PublicBrandRecord} from "../lib/brand-content";
import {Campaigns} from "./brand-world-sections";

// Keep published availability authoritative. Home is an ordering entry point, not the universe directory.
export default function BrandHome({orderingEnabled=false,recoveryAvailable=false,records=[],discovery={state:orderingEnabled?"unavailable":"disabled",drops:[]}}:{orderingEnabled?:boolean;recoveryAvailable?:boolean;records?:PublicBrandRecord[];discovery?:Discovery;archive?:ExperimentArchive}){
 const openDrops=orderingEnabled&&discovery.state==="ready"?discovery.drops.filter(d=>d.state==="open"):[];
 const menuHref=openDrops.length===1?dropMenuHref(openDrops[0].id):openDrops.length>1?"/drops":"/menu";
 const signatures=RECIPES.filter(r=>["classic","pothead","po_taco"].includes(r.key));
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-brand-home ph-condensed-home">
  <a className="ph-skip" href="#brand-headline">Skip to main content</a><ExploreNav page="home" openDropIds={openDrops.map(d=>d.id)}/>
  <div className="ph-issue-masthead ph-flagship-masthead"><span>EAST TEXAS · LOADED BAKED POTATOES</span><span className="ph-discovery-preview">Preview storefront · no real sales.</span></div>
  <section className="ph-hero ph-cover ph-brand-cover ph-flagship-cover" aria-labelledby="brand-headline">
   <div className="ph-flagship-copy"><p className="eyebrow">LOADED BAKED POTATOES</p><h1 id="brand-headline" tabIndex={-1}>Get baked.{" "}<span>Get loaded.</span></h1><p className="ph-hero-copy">Jumbo baked potatoes. Big flavor. Questionable personalities.</p><div className="ph-actions">{openDrops.length?<><a className="ph-primary" href={menuHref}>Order pickup <span aria-hidden="true">→</span></a><a className="ph-secondary" href="#signatures">See signatures</a></>:<><Link className="ph-primary" href="/menu">Explore the menu <span aria-hidden="true">→</span></Link><Link className="ph-secondary" href="/drops">Pickup drops</Link></>}</div><div className="ph-hero-availability"><span aria-hidden="true" data-open={openDrops.length>0}/>{openDrops.length?`${openDrops.length} pickup ${openDrops.length===1?"drop":"drops"} open`:discovery.state==="unavailable"?"Pickup availability unavailable":"No pickup drops open"}</div><BudWelcome phrase={publishedProfile(records,"bud").phrase}/></div>
   <div className="ph-featured-potato"><div className="ph-featured-label"><span>01 / SIGNATURE SERIES</span><span>THE POT OF GOLD</span></div>
    {potOfGoldMedia.photo?<div className="ph-featured-photo"><Image src={potOfGoldMedia.photo} alt="The Pot of Gold baked potato topped with macaroni and cheese and crispy bacon" width={1152} height={1536} sizes="(max-width: 700px) 94vw, 52vw" priority/></div>:<div className="ph-featured-fallback ph-comic-hero"><CharacterArt id="bud" hero/><CharacterSpeech id="bud">{publishedProfile(records,"bud").phrase}</CharacterSpeech></div>}
    <div className="ph-featured-caption"><div><p className="eyebrow">SIGNATURE SPOTLIGHT</p><h2>The Pot of Gold.</h2><p>Mac and cheese, bacon and cheese blend.</p></div><strong>{dollars(RECIPES.find(r=>r.key==="pot_of_gold")!.priceCents)} <small>base price</small></strong></div>
    {potOfGoldMedia.video&&potOfGoldMedia.photo&&<details className="ph-featured-film"><summary>Watch the Pot of Gold <span aria-hidden="true">▶</span></summary><video controls playsInline muted preload="none" poster={potOfGoldMedia.photo} src={potOfGoldMedia.video} aria-label="Close-up video of The Pot of Gold"/></details>}
   </div>
  </section>

  <div className="ph-flagship-ribbon"><span>JUMBO POTATOES</span><span>BUILD IT YOUR WAY</span><span>CURBSIDE PICKUP</span></div>
  <Campaigns records={records} placement="homepage"/>
  <section id="signatures" tabIndex={-1} className="ph-home-signatures" aria-labelledby="signature-heading"><div className="ph-home-section-head"><div><p className="eyebrow">THE MENU / 01</p><h2 id="signature-heading">Find your favorite.</h2><p className="muted">A taste of the menu. Representative photos are labeled.</p></div><a className="ph-secondary" href={menuHref}>{openDrops.length?"View pickup menu":"See the full menu"} <span aria-hidden="true">→</span></a></div>
   <div className="ph-home-signature-grid">{signatures.map(r=>{const photo=recipeProductPhoto(r);return <article key={r.key} className="ph-signature-tile">{photo&&<ProductPhotoFrame photo={photo} className="ph-home-food-photo"/>}<div className="ph-signature-body"><h3>{r.label}</h3><p className="ph-signature-description">{Object.keys(r.slots).filter(k=>k!=="butter").map(k=>TOPPINGS.find(t=>t.key===k)?.label).filter(Boolean).join(" · ")}</p><p className="ph-signature-price">{dollars(r.priceCents)} <small>base price</small></p></div></article>;})}</div>
   <aside id="spud-club" tabIndex={-1} className="ph-build-editorial"><div><p className="eyebrow">BUD’S SPUD CLUB</p><h3>Build your own.</h3><p>Your potato. Your rules.</p><a className="ph-primary" href={menuHref}>{openDrops.length?"Start your order":"Start exploring"} <span aria-hidden="true">→</span></a></div><CharacterArt id="bud"/></aside>
  </section>
  <Campaigns records={records} placement="dessert"/>
  <section id="drops" tabIndex={-1} className="ph-home-drop ph-compact-home-drop" aria-labelledby="drop-heading"><div className="ph-home-drop-copy"><p className="eyebrow">EAST TEXAS / 02</p><h2 id="drop-heading">Pickup drops.</h2>{openDrops.length?<p className="ph-drop-state">{openDrops.length} pickup {openDrops.length===1?"drop":"drops"} open now.</p>:<p className="ph-drop-state">{discovery.state==="disabled"?"New customer ordering is not open.":discovery.state==="unavailable"?"Drop availability could not be checked. Please refresh.":"No pickup drops are currently open."}</p>}<p>Choose a potato, pick a time, pull up curbside.</p></div><Link className="ph-primary" href="/drops">See all drops <span aria-hidden="true">→</span></Link></section>
  <Campaigns records={records} placement="drop_announcement"/>
  <section id="explore" tabIndex={-1} className="ph-home-world-teaser"><div><p className="eyebrow">BEHIND THE SPUDS / 03</p><h2>There’s a whole world behind the potato.</h2><p>Meet Bud’s crew, discover Dr. Mash’s experiments, and uncover Spudnik’s secret stash.</p><Link className="ph-primary" href="/explore">Explore the universe <span aria-hidden="true">→</span></Link></div><div className="ph-home-world-art"><CharacterArt id="dr-mash"/><CharacterArt id="spudnik"/><CharacterArt id="bud"/></div></section>
  <section id="orders" tabIndex={-1} className="ph-home-orders ph-compact-home-orders" aria-labelledby="order-heading"><div><h2 id="order-heading">My order.</h2><p>Track your pickup or find a saved receipt.</p></div><div className="ph-actions">{recoveryAvailable&&<><Link className="ph-primary" href="/checkout">My checkout</Link><Link className="ph-secondary" href="/checkout/receipt">Saved receipt</Link></>}<Link className="ph-secondary" href="/guest/checkout?view=order">Previous orders</Link></div></section>
  <footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><div className="ph-home-footer-links"><Link href="/explore">Meet the Crew</Link><Link href="/owner">Owner access</Link></div></footer>
 </main></div>;
}

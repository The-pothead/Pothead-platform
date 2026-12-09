import Link from "next/link";
import {ExploreNav} from "./explore-nav";
import {CharacterArt,CharacterSpeech} from "./brand-art";
import {Campaigns,day} from "./brand-world-sections";
import {publishedProfile,type PublicBrandRecord} from "../lib/brand-content";
import {dropMenuHref,type Discovery} from "../lib/drop-discovery";
import {experimentLabel} from "../lib/menu-v2";

export default function BrandDrops({discovery={state:"disabled",drops:[]},records=[]}:{discovery?:Discovery;records?:PublicBrandRecord[]}){
 const drops=discovery.state==="ready"?discovery.drops:[];
 const open=drops.filter(d=>d.state==="open");
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-drops-page">
  <a className="ph-skip" href="#drops-content">Skip to pickup drops</a><ExploreNav page="drops" openDropIds={open.map(d=>d.id)}/>
  <header className="ph-drops-hero" id="drops-content" tabIndex={-1}><div><p className="eyebrow">BUCK RUSSET / THE TATER TERRITORY</p><h1>Find your drop.</h1><p>Small batches. Big flavor. Pick your release and we’ll see you curbside.</p><p className="ph-drops-preview">Public pickup releases coming soon.</p></div><div className="ph-drops-buck"><CharacterArt id="buck-russet"/><CharacterSpeech id="buck-russet">{publishedProfile(records,"buck-russet").phrase}</CharacterSpeech></div></header>
  <Campaigns records={records} placement="drop_announcement"/>
  <section aria-labelledby="available-drops"><div className="ph-home-section-head"><div><p className="eyebrow">PICKUP RELEASES · CENTRAL TIME</p><h2 id="available-drops">Available drops.</h2></div><span className="ph-drops-count">{open.length} open</span></div>
   {!drops.length?<div className="ph-drops-empty"><CharacterArt id="grumpy-gus"/><div><h3>{discovery.state==="unavailable"?"Can’t check drops right now.":"Nothing on the calendar just yet."}</h3><p>{discovery.state==="unavailable"?"Pickup availability could not be verified. Refresh before choosing a release.":discovery.state==="disabled"?"We're preparing for our first public release. Check back for opening announcements.":"No pickup drops are currently published."}</p><div className="ph-actions">{discovery.state==="unavailable"&&<a className="ph-primary" href="/drops">Refresh drops</a>}<Link className="ph-secondary" href="/menu">Browse the menu</Link></div></div></div>:<div className="ph-drops-grid">{[...drops].sort((a,b)=>Number(b.state==="open")-Number(a.state==="open")||Date.parse(a.pickupStart)-Date.parse(b.pickupStart)).map(d=><article className="ph-drop-release" data-state={d.state} key={d.id}><div className="ph-drop-release-top"><span className="eyebrow">PICKUP RELEASE</span><span className="ph-drop-release-status">{d.state==="open"?"Ordering open":d.state==="sold_out"?"Sold out":"No pickup windows"}</span></div><h3>{d.label}</h3><dl><div><dt>Location</dt><dd>{d.location}</dd></div><div><dt>Pickup window (CT)</dt><dd>{day(d.pickupStart)} – {day(d.pickupEnd)}</dd></div>{d.state==="open"&&<div><dt>Ordering closes (CT)</dt><dd>{day(d.salesClose)}</dd></div>}</dl>{d.experiments.length>0&&<div className="ph-drop-experiments"><strong>From the Spud Lab</strong>{d.experiments.map(x=><p key={x.key}>{experimentLabel(x.number)} · {x.label}{x.soldOut?" · Sold out":""}</p>)}</div>}{d.state==="open"?<Link className="ph-primary" href={dropMenuHref(d.id)}>View drop menu <span aria-hidden="true">→</span></Link>:<p className="muted">This release cannot accept new orders.</p>}</article>)}</div>}
  </section>
  <section className="ph-drops-how" aria-label="How pickup works"><h2>From drop to curb.</h2><ol>{[{title:"Choose a release",copy:"Check its location and pickup window."},{title:"Build your bag",copy:"Choose your potatoes and reserve a pickup time."},{title:"Pull up curbside",copy:"Use your saved pickup details and follow your order status."}].map((s,i)=><li key={s.title}><span aria-hidden="true">{i+1}</span><div><strong>{s.title}</strong><p>{s.copy}</p></div></li>)}</ol></section>
  <footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><Link href="/explore#buck-russet">Meet Buck Russet</Link></footer>
 </main></div>;
}

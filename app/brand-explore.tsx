import Link from "next/link";
import {CharacterArt,CrewProfiles,FoundingCrew} from "./brand-art";
import {ExploreNav} from "./explore-nav";
import {CHARACTERS,CHARACTER_DESTINATIONS} from "../lib/characters";
import {promotionsAt,publishedProfile,type PublicBrandRecord} from "../lib/brand-content";
import {dropMenuHref,type Discovery} from "../lib/drop-discovery";
import type {ExperimentArchive} from "../lib/experiment-archive";
import {Campaigns,LabReleases,PondArchive} from "./brand-world-sections";
export default function BrandExplore({records=[],discovery={state:"disabled",drops:[]},archive={state:"unavailable",experiments:[]}}:{records?:PublicBrandRecord[];discovery?:Discovery;archive?:ExperimentArchive}){
 const open=discovery.state==="ready"?discovery.drops.filter(d=>d.state==="open"):[];
 const menuHref=open.length===1?dropMenuHref(open[0].id):open.length>1?"/#drops":"/menu";
 const destinations:Record<string,string>={"spud-club":"#spud-club","spud-lab":"#spud-lab","secret-stash":"#secret-stash","drops":"/#drops","orders":"/#orders","good-spud-society":"#good-spud-society","spud-pond":"#spud-pond"};
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-potato-patch ph-explore-world">
  <a className="ph-skip" href="#explore-content">Skip to the universe</a><ExploreNav page="explore" openDropIds={open.map(d=>d.id)}/>
  <section className="ph-explore-cover" id="explore-content" tabIndex={-1}><div><p className="eyebrow">THE POTHEAD UNIVERSE / VOL. 01</p><h1>Meet the crew.<br/>Find your corner.</h1><p>Seven founding spuds. Seven personalities. A whole world of questionable decisions and incredible potatoes.</p><a className="ph-primary" href="#characters">Meet all seven <span aria-hidden="true">↓</span></a></div><FoundingCrew/></section>
  <nav className="ph-world-directory" aria-label="Explore character experiences">{CHARACTERS.map(c=>{const dest=CHARACTER_DESTINATIONS[c.id];return <a key={c.id} href={destinations[dest.anchor]} style={{"--world-accent":c.accent} as React.CSSProperties}><CharacterArt id={c.id}/><span><strong>{c.experience}</strong><small>{publishedProfile(records,c.id).name}</small></span><span className="ph-world-arrow" aria-hidden="true">→</span></a>;})}</nav>
  <section id="characters" tabIndex={-1}><div className="ph-home-section-head"><div><p className="eyebrow">CHARACTER FILES</p><h2>Seven spuds. Seven stories.</h2><p>Get to know their personalities, rivalries and roles in the crew.</p></div></div><nav className="ph-crew-directory" aria-label="Jump to character">{CHARACTERS.map(c=><a key={c.id} href={"#"+c.id}><span aria-hidden="true" style={{backgroundColor:c.accent}}/>{publishedProfile(records,c.id).name}</a>)}</nav><CrewProfiles records={records}/></section>
  <section className="ph-explore-experiences" aria-labelledby="world-experiences-heading"><div className="ph-home-section-head"><div><p className="eyebrow">THE EXPERIENCES</p><h2 id="world-experiences-heading">Step into their world.</h2></div></div>
   <article id="spud-club" tabIndex={-1} className="ph-explore-experience"><CharacterArt id="bud"/><div><p className="eyebrow">BUD THE SPUD</p><h3>The Spud Club</h3><p>Start with a jumbo baked potato, make it your own, and find your favorite combination.</p><Link className="ph-primary" href={menuHref}>Build your own →</Link></div></article>
   <article id="spud-lab" tabIndex={-1} className="ph-explore-experience"><CharacterArt id="dr-mash"/><div><p className="eyebrow">DR. MASH’S LABORATORY</p><h3>The Spud Lab</h3><p>{publishedProfile(records,"dr-mash").phrase}</p><LabReleases discovery={discovery}/></div></article>
   <article id="secret-stash" tabIndex={-1} className="ph-explore-experience"><CharacterArt id="spudnik"/><div><p className="eyebrow">CLASSIFIED / CASE FILES</p><h3>The Secret Stash</h3><p>{publishedProfile(records,"spudnik").phrase}</p><Campaigns records={records} placement="secret_stash"/>{!promotionsAt(records,"secret_stash").length&&<p className="ph-universe-status">No new teasers yet.</p>}</div></article>
   <article id="spud-pond" tabIndex={-1} className="ph-explore-experience"><CharacterArt id="grumpy-gus"/><div><p className="eyebrow">GRUMPY GUS’S ARCHIVE</p><h3>Spud Pond</h3><p>{publishedProfile(records,"grumpy-gus").phrase}</p><PondArchive archive={archive}/><a className="ph-secondary" href="#spud-lab">Current experiments</a></div></article>
   <article id="good-spud-society" tabIndex={-1} className="ph-explore-experience"><CharacterArt id="sunny-sprout"/><div><p className="eyebrow">SUNNY’S CORNER</p><h3>The Good Spud Society.</h3><p>Good food is better with good company. Thanks for being part of our story.</p><Campaigns records={records} placement="appreciation"/></div></article>
  </section><footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><Link href="/">Back home</Link></footer>
 </main></div>;
}

import Link from "next/link";
import {notFound,redirect} from "next/navigation";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {previewAuth} from "../../lib/preview-api";
import {ExploreNav} from "../explore-nav";
import {CrewProfiles} from "../brand-art";
import {CHARACTERS} from "../../lib/characters";
import {publishedProfile} from "../../lib/brand-content";
import {publishedBrand} from "../../lib/brand-content-server";
import {publishedDrops} from "../../lib/drop-discovery-server";
export const metadata:Metadata={title:"Meet the Crew | The Pothead",description:"Meet the seven founding characters of The Pothead.",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default async function PotatoPatch(){
 if(process.env.VERCEL_ENV==="production")notFound();
 const cfg=previewAuth();
 if(cfg&&(await headers()).get("host")!==new URL(cfg.origin).host)redirect(new URL("/crew",cfg.origin).href);
 const host=(await headers()).get("host");
 const [records,discovery]=await Promise.all([publishedBrand(host),publishedDrops(host)]);
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-potato-patch">
  <a className="ph-skip" href="#crew-content">Skip to the crew</a><ExploreNav page="crew" openDropIds={discovery.state==="ready"?discovery.drops.filter(d=>d.state==="open").map(d=>d.id):[]}/>
  <section className="ph-patch-intro" id="crew-content" tabIndex={-1} aria-labelledby="patch-heading"><p className="eyebrow">THE POTATO PATCH · VOL. 01</p><h1 id="patch-heading">Meet the Crew.</h1><p>Good food. Questionable personalities.</p><div className="ph-actions"><Link className="ph-primary" href="/menu">Explore the menu preview <span aria-hidden="true">→</span></Link></div></section>
  <nav className="ph-crew-directory" aria-label="Jump to character">{CHARACTERS.map(c=><a key={c.id} href={"#"+c.id}><span aria-hidden="true" style={{backgroundColor:c.accent}}/>{publishedProfile(records,c.id).name}</a>)}</nav>
  <CrewProfiles records={records}/>
  <footer className="ph-footer"><strong>Get Baked. Get Loaded.</strong><Link href={cfg?"/#orders":"/"}>{cfg?"My order":"Home"}</Link></footer>
 </main></div>;
}

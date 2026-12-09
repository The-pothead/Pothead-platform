import Link from "next/link";
import {ExploreNav} from "./explore-nav";
import {CharacterArt} from "./brand-art";
export default function NotFound(){return <div className="storefront-shell ph-discovery-shell"><main className="wrap"><ExploreNav page="home"/><section className="ph-not-found-panel"><div><p className="eyebrow">404 / A LITTLE LOST</p><h1>Well, spud.</h1><p>This page isn’t available. Online ordering is coming soon.</p><Link className="ph-primary" href="/">Back home</Link></div><CharacterArt id="grumpy-gus"/></section></main></div>;}

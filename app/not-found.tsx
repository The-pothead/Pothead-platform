import Link from "next/link";
import {CharacterArt,BrandWordmark} from "./brand-art";
import {ExploreNav} from "./explore-nav";
export default function NotFound(){
 const preview=process.env.VERCEL_ENV!=="production";
 return <div className="storefront-shell ph-discovery-shell"><main className="wrap ph-not-found"><a className="ph-skip" href="#not-found-title">Skip to page message</a>{preview?<ExploreNav page="home"/>:<header className="site-header"><Link href="/" aria-label="The Pothead home"><BrandWordmark compact/></Link></header>}<section className="ph-not-found-panel"><div><p className="eyebrow">404 / A LITTLE LOST</p><h1 id="not-found-title" tabIndex={-1}>Well, spud.</h1><p>This page is unavailable. The link may be old, or the pickup release may no longer be available.</p><div className="ph-actions">{preview?<><Link className="ph-primary" href="/drops">Find pickup drops</Link><Link className="ph-secondary" href="/orders">Find my order</Link></>:<Link className="ph-primary" href="/">Back home</Link>}</div>{preview&&<Link className="ph-back" href="/">Back home</Link>}</div><CharacterArt id="grumpy-gus"/></section></main></div>;
}

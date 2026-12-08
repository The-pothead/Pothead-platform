import {notFound} from "next/navigation";
import SiteNav from "../site-nav";
import MenuBuilder from "./menu-builder";
import type {Metadata} from "next";
export const metadata:Metadata={title:"Menu builder | The Pothead",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default function Page(){
 // Never expose a non-authoritative builder on the commercial deployment.
 if(process.env.VERCEL_ENV==="production")notFound();
 return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#menu-content">Skip to menu</a><SiteNav/><div id="menu-content"><MenuBuilder/></div><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

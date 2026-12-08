import Link from "next/link";
import {BrandWordmark} from "./brand-art";
import {ExploreNav} from "./explore-nav";
import {previewAuth} from "../lib/preview-api";
import {authConfig} from "../lib/owner-auth";
export default function SiteNav({ownerPage=false,checkoutPage=false,orderView=false,crewPage=false}:{ownerPage?:boolean;checkoutPage?:boolean;orderView?:boolean;crewPage?:boolean}){
 const config=authConfig(),preview=previewAuth();
 const ownerHref=config?new URL("/owner",config.origin).href:"/owner";
 const homeHref=config?new URL("/",config.origin).href:"/";
 const permanent=process.env.VERCEL_ENV==="production";
 if(preview&&!permanent&&!ownerPage)return <ExploreNav page={orderView?"orders":checkoutPage?"drops":crewPage?"crew":"menu"} homeHref={homeHref}/>;
 const discovery=false;
 const orderHref=preview?new URL("/guest/checkout",preview.origin).href:permanent?"/guest/checkout":homeHref+"#order";
 return <header className="site-header">
  <Link href={homeHref} className="brand" aria-label="The Pothead home"><BrandWordmark compact/></Link>
  <nav className="site-nav" aria-label="Main navigation">
   <Link href={homeHref} aria-current={!preview&&!ownerPage&&!checkoutPage&&!crewPage?"page":undefined} className="nav-link">Home</Link>
   {!permanent&&<Link href="/menu" className="nav-link">{preview?"Menu preview":"Menu"}</Link>}
   <Link href={discovery?homeHref+"#drops":orderHref} className="nav-link" aria-current={checkoutPage&&!orderView?"page":undefined}>{discovery?"Pickup drops":"Order"}</Link>
   {(preview||permanent)&&<Link href={discovery?homeHref+"#orders":orderHref+"?view=order"} className="nav-link" aria-current={orderView?"page":undefined}>My order</Link>}
   {!permanent&&(crewPage||checkoutPage&&orderView)&&<Link href="/crew" className="nav-link" aria-current={crewPage?"page":undefined}>Meet the Crew</Link>}
   {(!preview||ownerPage)&&<a href={ownerHref} className="nav-owner" aria-current={ownerPage?"page":undefined}>Owner Sign In</a>}
  </nav>
 </header>;
}

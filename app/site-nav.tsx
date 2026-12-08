import Link from "next/link";
import {BrandWordmark} from "./brand-art";
import {previewAuth} from "../lib/preview-api";
import {authConfig} from "../lib/owner-auth";
export default function SiteNav({ownerPage=false,checkoutPage=false,orderView=false,crewPage=false}:{ownerPage?:boolean;checkoutPage?:boolean;orderView?:boolean;crewPage?:boolean}){
 const config=authConfig(),preview=previewAuth();
 const ownerHref=config?new URL("/owner",config.origin).href:"/owner";
 const homeHref=config?new URL("/",config.origin).href:"/";
 const permanent=process.env.VERCEL_ENV==="production";
 const orderHref=preview?new URL("/guest/checkout",preview.origin).href:permanent?"/guest/checkout":homeHref+"#order";
 return <header className="site-header">
  <Link href={preview?orderHref:homeHref} className="brand" aria-label="The Pothead home"><BrandWordmark compact/></Link>
  <nav className="site-nav" aria-label="Main navigation">
   {!preview&&<Link href={homeHref} aria-current={ownerPage||checkoutPage||crewPage?undefined:"page"} className="nav-link">Home</Link>}
   {!permanent&&<Link href="/menu" className="nav-link">Menu</Link>}
   <Link href={orderHref} className="nav-link" aria-current={checkoutPage&&!orderView?"page":undefined}>Order</Link>
   {(preview||permanent)&&<Link href={orderHref+"?view=order"} className="nav-link" aria-current={orderView?"page":undefined}>My order</Link>}
   {!permanent&&(crewPage||checkoutPage&&orderView)&&<Link href="/crew" className="nav-link" aria-current={crewPage?"page":undefined}>Meet the Crew</Link>}
   {(!preview||ownerPage)&&<a href={ownerHref} className="nav-owner" aria-current={ownerPage?"page":undefined}>Owner Sign In</a>}
  </nav>
 </header>;
}

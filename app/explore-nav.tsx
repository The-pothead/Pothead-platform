import Link from "next/link";
import {BrandWordmark} from "./brand-art";

type NavIcon="menu"|"drops"|"explore"|"orders";
function ExploreIcon({kind}:{kind:NavIcon}){
 const paths:Record<NavIcon,string>={menu:"M5 3v8c0 2 4 2 4 0V3 M7 3v18 M17 3v18 M17 3c-5 4-5 10 0 10",drops:"M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16",explore:"M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M15.5 8.5l-2 5-5 2 2-5z",orders:"M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"};
 return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]}/></svg>;
}
// Only discovery pages mount the bottom bar. Transactional screens retain their existing controls.
export function ExploreNav({page,orderOpen=false}:{page:"home"|"crew";orderOpen?:boolean}){
 const home=page==="home",section=(id:string)=>(home?"":"/")+"#"+id;
 return <>
 <header className="site-header ph-explore-header">
  <Link href="/" className="brand" aria-label="The Pothead home"><BrandWordmark compact/></Link>
  <nav className="ph-explore-desktop" aria-label="Storefront navigation">
   <Link href="/menu">Menu preview</Link><a href={section("drops")}>Drops</a><a href={section("spud-lab")}>Spud Lab</a><a href={section("explore")}>Explore</a><a href={section("orders")}>My order</a>
  </nav>
  <a className="ph-primary ph-explore-order" href={section("drops")}>{orderOpen?"Order pickup":"Pickup drops"} <span aria-hidden="true">→</span></a>
 </header>
 <nav className="ph-explore-bottom" aria-label="Mobile storefront navigation">
  {([{kind:"menu",label:"Menu preview",href:"/menu"},{kind:"drops",label:"Drops",href:section("drops")},{kind:"explore",label:"Explore",href:section("explore")},{kind:"orders",label:"My order",href:section("orders")}] as const).map(item=><a key={item.kind} href={item.href}><ExploreIcon kind={item.kind}/><span>{item.label}</span></a>)}
 </nav>
 </>;
}

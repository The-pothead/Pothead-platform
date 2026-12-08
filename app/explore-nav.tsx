"use client";
import {useEffect,useRef,useState,type MouseEvent} from "react";
import {BrandWordmark} from "./brand-art";

export type StorefrontDestination="home"|"menu"|"drops"|"explore"|"orders";
type StorefrontPage="home"|"crew"|"menu"|"orders"|"drops";
export const NAVIGATION_CHECK="pothead:check-navigation";
const icons:Record<StorefrontDestination,string>={home:"M3 11l9-8 9 8 M5 10v11h5v-7h4v7h5V10",menu:"M5 3v8c0 2 4 2 4 0V3 M7 3v18 M17 3v18 M17 3c-5 4-5 10 0 10",drops:"M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16",explore:"M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M15.5 8.5l-2 5-5 2 2-5z",orders:"M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"};
function ExploreIcon({kind}:{kind:StorefrontDestination}){return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[kind]}/></svg>;}
export function ExploreNav({page,menuHref="/menu",homeHref="/"}:{page:StorefrontPage;menuHref?:string;homeHref?:string}){
 const [hash,setHash]=useState(""),[pending,setPending]=useState<string|null>(null);
 const confirmation=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=confirmation.current;if(pending&&dialog&&!dialog.open)dialog.showModal();else if(!pending&&dialog?.open)dialog.close();},[pending]);
 useEffect(()=>{const sync=()=>setHash(window.location.hash);sync();window.addEventListener("hashchange",sync);return ()=>window.removeEventListener("hashchange",sync);},[]);
 const section=(id:string)=>(page==="home"?"":homeHref)+"#"+id;
 const active:StorefrontDestination=page==="home"?hash==="#drops"?"drops":hash==="#orders"?"orders":["#explore","#spud-lab","#secret-stash","#spud-pond"].includes(hash)?"explore":"home":page==="crew"?"explore":page;
 const items:{kind:StorefrontDestination;label:string;href:string}[]=[{kind:"home",label:"Home",href:homeHref},{kind:"menu",label:"Menu",href:menuHref},{kind:"drops",label:"Drops",href:section("drops")},{kind:"explore",label:"Explore",href:section("explore")},{kind:"orders",label:"My order",href:section("orders")}];
 function follow(e:MouseEvent<HTMLAnchorElement>,href:string){
  if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  const next=new URL(href,window.location.href),current=new URL(window.location.href);
  if(next.href===current.href){e.preventDefault();return;}
  if(next.origin===current.origin&&next.pathname===current.pathname&&next.search===current.search&&next.hash)return;
  if(!window.dispatchEvent(new Event(NAVIGATION_CHECK,{cancelable:true}))){e.preventDefault();setPending(next.href);}
 }
 const links=(mobile:boolean)=>items.map(item=><a key={item.kind} href={item.href} aria-current={active===item.kind?"page":undefined} onClick={e=>follow(e,item.href)}>{mobile&&<ExploreIcon kind={item.kind}/>}<span>{item.label}</span></a>);
 return <>
  <header className="site-header ph-explore-header ph-global-nav">
   <a href={homeHref} className="brand" aria-label="The Pothead home" onClick={e=>follow(e,homeHref)}><BrandWordmark compact/></a>
   <nav className="ph-explore-desktop" aria-label="Storefront navigation">{links(false)}</nav>
  </header>
  <nav className="ph-explore-bottom" aria-label="Mobile storefront navigation">{links(true)}</nav>
  <dialog ref={confirmation} className="ph-nav-confirm" role="alertdialog" aria-labelledby="ph-nav-confirm-title" onCancel={()=>setPending(null)}><div><h2 id="ph-nav-confirm-title">Leave your current build?</h2><p>Your unsaved potato selections may be lost. A saved order can still be found under My order.</p><div className="ph-actions"><button autoFocus className="ph-secondary" onClick={()=>setPending(null)}>Keep building</button><button className="ph-primary" onClick={()=>{if(pending)window.location.assign(pending);}}>Leave page</button></div></div></dialog>
 </>;
}

import {notFound,redirect} from "next/navigation";
import {cookies,headers} from "next/headers";
import {ExploreNav} from "../explore-nav";
import MenuBuilder from "./menu-builder";
import {ownerWorkspaceConfig,ownerRpc} from "../../lib/preview-api";
import {COOKIE} from "../../lib/owner-auth";
import {snapshotMenu} from "../../lib/menu-v2-snapshot";
import type {SnapshotMenu} from "../../lib/menu-v2-snapshot";
import type {Metadata} from "next";
import {customerCheckoutConfig,customerCheckoutWorker,checkedCustomerMenu,customerMenuProjection} from "../../lib/customer-checkout-transport";
import {CustomerNav} from "../checkout/customer-nav";
export const metadata:Metadata={title:"Menu builder | The Pothead",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{drop?:string;customer?:string}>}){
 const {drop,customer}=await searchParams;
 if(customer==="1"){
  const cfg=customerCheckoutConfig();
  if(!cfg?.enabled||typeof drop!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(drop)||(await headers()).get("host")!==new URL(cfg.origin).host)notFound();
  let menu;
  try{menu=customerMenuProjection(checkedCustomerMenu(await customerCheckoutWorker(cfg.key)("menu",null,{dropId:drop}),drop));}catch{notFound();}
  return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#menu-content">Skip to menu</a><CustomerNav dropId={drop}/><div id="menu-content" tabIndex={-1}><MenuBuilder key={menu.menu.catalog.version} snapshot={menu.menu} customer={menu}/></div><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
 }
 let snapshot:SnapshotMenu|undefined;
 if(drop!==undefined){
  if(typeof drop!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(drop))notFound();
  const cfg=ownerWorkspaceConfig();
  if(!cfg||(await headers()).get("host")!==new URL(cfg.origin).host)notFound();
  const r=await ownerRpc(cfg,(await cookies()).get(COOKIE)?.value,"menu_v2_drop",{p_drop:drop});
  if(!r.ok&&r.status===403)redirect("/owner?section=menu");
  if(!r.ok||!r.data?.saved||r.data.drop?.id!==drop)notFound();
  try{snapshot=snapshotMenu(r.data.saved,r.data.drop);}catch{notFound();}
 }else if(process.env.VERCEL_ENV==="production")notFound();
 return <div className="storefront-shell"><main className="wrap"><a className="ph-skip" href="#menu-content">Skip to menu</a><ExploreNav page="menu" menuHref={snapshot&&drop?"/menu?drop="+encodeURIComponent(drop):"/menu"}/><div id="menu-content" tabIndex={-1}><MenuBuilder key={snapshot?.catalog.version??"fixture"} snapshot={snapshot}/></div><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

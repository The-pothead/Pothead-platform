import {notFound} from "next/navigation";
import Link from "next/link";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {customerCheckoutConfig} from "../../lib/customer-checkout-transport";
import {CustomerNav} from "./customer-nav";
import CustomerCheckoutFlow from "./customer-checkout-flow";
import {publishedDrops} from "../../lib/drop-discovery-server";
export const metadata:Metadata={title:"My checkout | The Pothead",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default async function Page(){
 const cfg=customerCheckoutConfig(),host=(await headers()).get("host");
 // Recovery remains available when new checkout creation is disabled.
 if(!cfg||host!==new URL(cfg.origin).host)notFound();
 const discovery=await publishedDrops(host);
 return <div className="storefront-shell"><main className="wrap"><CustomerNav openDropIds={discovery.state==="ready"?discovery.drops.filter(d=>d.state==="open").map(d=>d.id):[]}/><div className="ph-order-return"><Link href="/orders">← My order hub</Link></div><CustomerCheckoutFlow/><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

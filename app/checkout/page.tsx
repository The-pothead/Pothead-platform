import {notFound} from "next/navigation";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {customerCheckoutConfig} from "../../lib/customer-checkout-transport";
import {CustomerNav} from "./customer-nav";
import CustomerCheckoutFlow from "./customer-checkout-flow";
export const metadata:Metadata={title:"My checkout | The Pothead",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default async function Page(){
 const cfg=customerCheckoutConfig();
 // Recovery remains available when new checkout creation is disabled.
 if(!cfg||(await headers()).get("host")!==new URL(cfg.origin).host)notFound();
 return <div className="storefront-shell"><main className="wrap"><CustomerNav/><CustomerCheckoutFlow/><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

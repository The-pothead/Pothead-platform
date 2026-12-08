import {notFound} from "next/navigation";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {customerCheckoutConfig} from "../../../lib/customer-checkout-transport";
import {CustomerNav} from "../customer-nav";
import SavedReceipt from "./saved-receipt";
export const metadata:Metadata={title:"Saved receipt | The Pothead",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default async function Page(){
 const cfg=customerCheckoutConfig();if(!cfg||(await headers()).get("host")!==new URL(cfg.origin).host)notFound();
 return <div className="storefront-shell"><main className="wrap"><CustomerNav/><SavedReceipt/><footer className="ph-footer">THE POTHEAD · Get Baked. Get Loaded.</footer></main></div>;
}

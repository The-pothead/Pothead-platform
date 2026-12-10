import {notFound,redirect} from "next/navigation";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {previewAuth} from "../../lib/preview-api";
import {customerCheckoutConfig} from "../../lib/customer-checkout-transport";
import {publishedBrand} from "../../lib/brand-content-server";
import {publishedDrops} from "../../lib/drop-discovery-server";
import BrandOrders from "../brand-orders";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"My Order | The Pothead",description:"Find your checkout, track pickup and recover saved receipts.",robots:{index:false,follow:false}};
export default async function Orders(){
 if(process.env.VERCEL_ENV==="production")notFound();
 const cfg=previewAuth(),customer=customerCheckoutConfig(),host=(await headers()).get("host");
 if(cfg&&host!==new URL(cfg.origin).host)redirect(new URL("/orders",cfg.origin).href);
 const [records,discovery]=await Promise.all([publishedBrand(host),publishedDrops(host)]);
 return <BrandOrders records={records} discovery={discovery} recoveryAvailable={!!customer&&host===new URL(customer.origin).host} legacyAvailable={!!cfg&&host===new URL(cfg.origin).host}/>;
}

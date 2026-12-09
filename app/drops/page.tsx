import {notFound,redirect} from "next/navigation";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {previewAuth} from "../../lib/preview-api";
import {publishedBrand} from "../../lib/brand-content-server";
import {publishedDrops} from "../../lib/drop-discovery-server";
import BrandDrops from "../brand-drops";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Pickup Drops | The Pothead",description:"Find published pickup releases and choose your next loaded potato.",robots:{index:false,follow:false}};
export default async function Drops(){
 if(process.env.VERCEL_ENV==="production")notFound();
 const cfg=previewAuth(),host=(await headers()).get("host");
 if(cfg&&host!==new URL(cfg.origin).host)redirect(new URL("/drops",cfg.origin).href);
 const [records,discovery]=await Promise.all([publishedBrand(host),publishedDrops(host)]);
 return <BrandDrops records={records} discovery={discovery}/>;
}

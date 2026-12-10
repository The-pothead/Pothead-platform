import {notFound,redirect} from "next/navigation";
import {headers} from "next/headers";
import type {Metadata} from "next";
import {previewAuth} from "../../lib/preview-api";
import {publishedBrand} from "../../lib/brand-content-server";
import {publishedDrops} from "../../lib/drop-discovery-server";
import {publishedExperimentArchive} from "../../lib/experiment-archive-server";
import BrandExplore from "../brand-explore";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Explore the Universe | The Pothead",description:"Meet the seven founding spuds and explore their world.",robots:{index:false,follow:false}};
export default async function Explore(){
 if(process.env.VERCEL_ENV==="production")notFound();
 const cfg=previewAuth(),host=(await headers()).get("host");
 if(cfg&&host!==new URL(cfg.origin).host)redirect(new URL("/explore",cfg.origin).href);
 const [records,discovery,archive]=await Promise.all([publishedBrand(host),publishedDrops(host),publishedExperimentArchive(host)]);
 return <BrandExplore records={records} discovery={discovery} archive={archive}/>;
}

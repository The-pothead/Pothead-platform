import type { Metadata } from "next";
import type { ReactNode } from "react";
import {Bowlby_One_SC,Barlow_Condensed,DM_Sans} from "next/font/google";
const bowlby=Bowlby_One_SC({weight:"400",subsets:["latin"],display:"swap",variable:"--font-bowlby"});
const barlow=Barlow_Condensed({weight:"700",subsets:["latin"],display:"swap",variable:"--font-barlow"});
const dm=DM_Sans({weight:["400","500","700"],subsets:["latin"],display:"swap",variable:"--font-dm"});
import "./globals.css";
import "./storefront-brand.css";
import "./brand-v01.css";
export const metadata: Metadata = {title:"The Pothead | Get Baked. Get Loaded.",description:"Limited-release loaded baked potatoes.",robots:{index:false,follow:false}};
export default function Layout({children}:{children:ReactNode}){return <html lang="en" className={`${bowlby.variable} ${barlow.variable} ${dm.variable}`}><body>{children}</body></html>}

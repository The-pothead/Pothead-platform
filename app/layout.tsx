import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./storefront-brand.css";
export const metadata: Metadata = {title:"The Pothead | Get Baked. Get Loaded.",description:"Limited-release loaded baked potatoes.",robots:{index:false,follow:false}};
export default function Layout({children}:{children:ReactNode}){return <html lang="en"><body>{children}</body></html>}

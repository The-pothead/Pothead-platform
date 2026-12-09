import type {Metadata} from "next";
import BrandExplore from "../brand-explore";
export const metadata:Metadata={title:"Explore the Universe | The Pothead"};
export default function Explore(){return <BrandExplore archive={{state:"ready",experiments:[]}}/>;}

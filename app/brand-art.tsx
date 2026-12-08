import Image from "next/image";

const artReady=process.env.NEXT_PUBLIC_PH_ART_READY==="true";
const crew=["detective","cowboy","diner","scientist","fisherman","flower"] as const;
export function BrandWordmark({compact=false}:{compact?:boolean}){
 return <span className={"ph-wordmark"+(compact?" ph-wordmark-compact":"")}>{artReady?<Image src="/brand/wordmark.webp" width={1500} height={750} alt="The Pothead — Get Baked. Get Loaded." unoptimized priority={!compact}/>:<span className="ph-wordmark-fallback">THE POTHEAD<small>GET BAKED. GET LOADED.</small></span>}</span>;
}
export function MascotPortrait({lead=false,rotation=0,className=""}:{lead?:boolean;rotation?:number;className?:string}){
 if(!artReady)return null;
 const character=lead?"main":crew[((rotation%crew.length)+crew.length)%crew.length];
 return <span className={"ph-mascot-portrait "+className} aria-hidden="true"><Image src={"/brand/"+character+".webp"} width={240} height={240} alt="" unoptimized/></span>;
}
export function FoundingCrew(){
 if(!artReady)return null;
 return <figure className="ph-crew-art"><Image src="/brand/founding-crew.webp" width={1400} height={1050} alt="The seven illustrated founding crew characters of The Pothead" unoptimized priority/><figcaption>Good food. Questionable personalities.</figcaption></figure>;
}

import Image from "next/image";

const artReady=process.env.NEXT_PUBLIC_PH_ART_READY==="true";
const crew=["detective","cowboy","diner","scientist","fisherman","flower"] as const;
export function BrandWordmark({compact=false}:{compact?:boolean}){
 return <span className={"ph-wordmark"+(compact?" ph-wordmark-compact":"")}>{artReady?<Image src="/brand/wordmark.webp" width={1500} height={750} alt="The Pothead — Get Baked. Get Loaded." unoptimized preload={!compact}/>:<span className="ph-wordmark-fallback">THE POTHEAD<small>GET BAKED. GET LOADED.</small></span>}</span>;
}
export function MascotPortrait({lead=false,rotation=0,className=""}:{lead?:boolean;rotation?:number;className?:string}){
 if(!artReady)return null;
 const character=lead?"main":crew[((rotation%crew.length)+crew.length)%crew.length];
 return <span className={"ph-mascot-portrait ph-comic-mini "+className} aria-hidden="true"><ComicArt character={character}/></span>;
}
export function FoundingCrew(){
 if(!artReady)return null;
 return <figure className="ph-crew-art"><Image src="/brand/founding-crew.webp" width={1400} height={1050} alt="The seven illustrated founding crew characters of The Pothead" unoptimized preload/><figcaption>Good food. Questionable personalities.</figcaption></figure>;
}

export type ComicCharacter="main"|"detective"|"cowboy"|"diner"|"flower"|"scientist"|"fisherman";
export function ComicArt({character="main",hero=false}:{character?:ComicCharacter;hero?:boolean}){
 if(!artReady)return null;
 return <span className={"ph-comic-art"+(hero?" ph-comic-art-hero":"")} aria-hidden="true"><Image src={"/brand/comic/"+character+".webp"} width={768} height={768} alt="" unoptimized preload={hero}/></span>;
}
export function ComicBeat({character,caption,number}:{character:ComicCharacter;caption:string;number?:string}){
 return <div className="ph-comic-beat" aria-hidden="true">{number&&<span className="ph-comic-number">{number}</span>}<ComicArt character={character}/><span className="ph-comic-caption">{caption}</span></div>;
}
export function CrewStrip(){
 if(!artReady)return null;
 return <section className="ph-comic-crew ph-scroll-panel" aria-labelledby="crew-heading"><header><p className="eyebrow">THE FOUNDING CREW</p><h2 id="crew-heading">Good food.<br/>Questionable personalities.</h2></header><div className="ph-comic-crew-grid">{(["detective","cowboy","diner","main","flower","scientist","fisherman"] as const).map((character,i)=><figure key={character} className={"ph-comic-character ph-scroll-panel "+(character==="main"?"ph-comic-character-lead":"")}><span className="ph-comic-number">{String(i+1).padStart(2,"0")}</span><ComicArt character={character}/></figure>)}</div></section>;
}

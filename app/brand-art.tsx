import Image from "next/image";
import Link from "next/link";
import {CHARACTERS,CHARACTER_BY_ART,CHARACTER_BY_ID,CHARACTER_DESTINATIONS,characterArtPath,type CharacterId,type ComicCharacter,type CharacterMoment} from "../lib/characters";
import {publishedProfile,type PublicBrandRecord} from "../lib/brand-content";
export type {ComicCharacter} from "../lib/characters";

const artReady=process.env.NEXT_PUBLIC_PH_ART_READY==="true";
const crew=["detective","cowboy","diner","scientist","fisherman","flower"] as const;
export function BrandWordmark({compact=false}:{compact?:boolean}){
 return <span className={"ph-wordmark"+(compact?" ph-wordmark-compact":"")}>{artReady?<Image src="/brand/wordmark.webp" width={1500} height={750} alt="The Pothead — Get Baked. Get Loaded." unoptimized preload={!compact}/>:<span className="ph-wordmark-fallback">THE POTHEAD<small>GET BAKED. GET LOADED.</small></span>}</span>;
}
export function MascotPortrait({lead=false,rotation=0,className="",characterId}:{lead?:boolean;rotation?:number;className?:string;characterId?:CharacterId}){
 if(!artReady)return null;
 const character=characterId?CHARACTER_BY_ID[characterId].art:lead?"main":crew[((rotation%crew.length)+crew.length)%crew.length];
 return <span className={"ph-mascot-portrait ph-comic-mini "+className} aria-hidden="true"><ComicArt character={character}/></span>;
}
export function FoundingCrew(){
 if(!artReady)return null;
 return <figure className="ph-crew-art"><Image src="/brand/founding-crew.webp" width={1400} height={1050} alt="The seven illustrated founding crew characters of The Pothead" unoptimized loading="lazy"/><figcaption>Good food. Questionable personalities.</figcaption></figure>;
}

export function CharacterArt({id,hero=false,decorative=true}:{id:CharacterId;hero?:boolean;decorative?:boolean}){
 if(!artReady)return null;
 const c=CHARACTER_BY_ID[id];
 return <span className={"ph-comic-art"+(hero?" ph-comic-art-hero":"")} aria-hidden={decorative?true:undefined}><Image src={characterArtPath(id)} width={768} height={768} alt={decorative?"":c.name+" — "+c.role} unoptimized preload={hero}/></span>;
}
export function ComicArt({character="main",hero=false}:{character?:ComicCharacter;hero?:boolean}){
 return <CharacterArt id={CHARACTER_BY_ART[character].id} hero={hero}/>;
}
export function CharacterSpeech({id,children}:{id:CharacterId;children?:string}){
 const c=CHARACTER_BY_ID[id];
 return <blockquote className="ph-character-speech"><p>{children??c.phrase}</p><cite>— {c.name}</cite></blockquote>;
}
export function ComicBeat({character,caption,number}:{character:ComicCharacter;caption:string;number?:string}){
 return <div className="ph-comic-beat" aria-hidden="true">{number&&<span className="ph-comic-number">{number}</span>}<ComicArt character={character}/><span className="ph-comic-caption">{caption}</span></div>;
}
export function CrewStrip(){
 if(!artReady)return null;
 const permanent=process.env.VERCEL_ENV==="production";
 const ordered=["spudnik","buck-russet","betty-baker","bud","sunny-sprout","dr-mash","grumpy-gus"] as const;
 return <section className="ph-comic-crew ph-scroll-panel" aria-labelledby="crew-heading"><header><p className="eyebrow">THE FOUNDING CREW</p><h2 id="crew-heading">Good food.<br/>Questionable personalities.</h2></header><div className="ph-comic-crew-grid">{ordered.map((id,i)=>{const c=CHARACTER_BY_ID[id];return <figure key={id} className={"ph-comic-character ph-scroll-panel "+(c.lead?"ph-comic-character-lead":"")}><span className="ph-comic-number">{String(i+1).padStart(2,"0")}</span><CharacterArt id={id}/><figcaption className="ph-crew-strip-name">{c.name}</figcaption></figure>;})}</div>{!permanent&&<div className="ph-crew-strip-action"><Link className="ph-secondary" href="/crew">Meet the Crew <span aria-hidden="true">→</span></Link></div>}</section>;
}
export function CrewCard({id,records=[]}:{id:CharacterId;records?:PublicBrandRecord[]}){
 const c={...CHARACTER_BY_ID[id],...publishedProfile(records,id)},destination=CHARACTER_DESTINATIONS[id];
 return <article className={"ph-profile-card"+(c.lead?" ph-profile-lead":"")} id={c.id} tabIndex={-1} style={{"--character-accent":c.accent} as React.CSSProperties}>
  <div className="ph-profile-art"><span className="ph-profile-badge">{c.lead?"THE ORIGINAL":c.role}</span><CharacterArt id={id} decorative={false}/></div>
  <div className="ph-profile-copy"><p className="ph-profile-experience">{c.experience}</p><h2>{c.name}</h2><p className="ph-profile-personality">{c.personality}</p><p>{c.story}</p><blockquote className="ph-character-speech"><p>{c.phrase}</p><cite>— {c.name}</cite></blockquote><div className="ph-profile-destination"><small>EXPLORE {c.experience.toUpperCase()}</small><p>{destination.description}</p><Link className="ph-secondary" href={destination.anchor==="drops"?"/drops":destination.anchor==="orders"?"/#orders":"/explore#"+destination.anchor}>{destination.action} <span aria-hidden="true">→</span></Link></div></div>
 </article>;
}
export function CrewProfiles({records=[]}:{records?:PublicBrandRecord[]}){return <div className="ph-profile-grid">{CHARACTERS.map(c=><CrewCard key={c.id} id={c.id} records={records}/>)}</div>;}

export function CharacterMomentPanel({moment}:{moment:CharacterMoment}){
 return <aside className="ph-character-moment" data-character={moment.id} aria-label={CHARACTER_BY_ID[moment.id].name+" message"}><MascotPortrait characterId={moment.id}/><CharacterSpeech id={moment.id}>{moment.message}</CharacterSpeech></aside>;
}

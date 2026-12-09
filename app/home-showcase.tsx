"use client";
import Image from "next/image";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {photoLabel,type ProductPhoto} from "../lib/product-media";
type Slide={key:string;title:string;description:string;price:string;photo:ProductPhoto};
export default function HomeShowcase({slides,menuHref}:{slides:Slide[];menuHref:string}){
 const [index,setIndex]=useState(0),[paused,setPaused]=useState(false),[reduced,setReduced]=useState(true),[inView,setInView]=useState(false),[hover,setHover]=useState(false),[focused,setFocused]=useState(false),[pageVisible,setPageVisible]=useState(true);
 const root=useRef<HTMLDivElement>(null),touch=useRef<number|null>(null);
 useEffect(()=>{const media=window.matchMedia("(prefers-reduced-motion: reduce)");const sync=()=>setReduced(media.matches);sync();media.addEventListener("change",sync);return()=>media.removeEventListener("change",sync);},[]);
 useEffect(()=>{const sync=()=>setPageVisible(!document.hidden);sync();document.addEventListener("visibilitychange",sync);return()=>document.removeEventListener("visibilitychange",sync);},[]);
 useEffect(()=>{if(!root.current)return;if(!("IntersectionObserver" in window))return;const ob=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting&&entry.intersectionRatio>=.35),{threshold:.35});ob.observe(root.current);return()=>ob.disconnect();},[]);
 const running=slides.length>1&&!paused&&!reduced&&inView&&!hover&&!focused&&pageVisible;
 useEffect(()=>{if(!running)return;const timer=window.setTimeout(()=>setIndex(i=>(i+1)%slides.length),8000);return()=>window.clearTimeout(timer);},[running,index,slides.length]);
 function select(i:number){setPaused(true);setIndex((i+slides.length)%slides.length);}
 const slide=slides[index];
 if(!slide)return <div className="ph-featured-potato"><p>Explore our menu.</p><Link href={menuHref}>View menu</Link></div>;
 return <div ref={root} className="ph-featured-potato ph-showcase" role="region" aria-label="Featured potatoes" aria-roledescription="carousel" onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocusCapture={()=>setFocused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setFocused(false);}}>
  <div className="ph-featured-label"><span>THE SIGNATURE SERIES</span><span className="ph-showcase-counter">{String(index+1).padStart(2,"0")} / {String(slides.length).padStart(2,"0")}</span></div>
  <div className="ph-showcase-stage" onTouchStart={e=>{touch.current=e.touches[0]?.clientX??null;}} onTouchEnd={e=>{if(touch.current===null)return;const dx=(e.changedTouches[0]?.clientX??touch.current)-touch.current;touch.current=null;if(Math.abs(dx)>45)select(index+(dx<0?1:-1));}} onTouchCancel={()=>{touch.current=null;}}>
   <div className="ph-featured-photo" key={slide.key}><Image src={slide.photo.src} alt={slide.photo.alt} fill sizes="(max-width: 850px) 88vw, (max-width: 1100px) 44vw, 540px" style={{objectPosition:slide.photo.position??"center"}} priority={index===0}/><span className="ph-showcase-photo-label">{photoLabel(slide.photo)}</span></div>
   <div className="ph-showcase-shade" aria-hidden="true"/><span className="ph-showcase-stamp" aria-hidden="true">GET<br/>LOADED.</span>
   <button type="button" className="ph-showcase-arrow ph-showcase-prev" aria-label="Previous featured potato" onClick={()=>select(index-1)}>‹</button><button type="button" className="ph-showcase-arrow ph-showcase-next" aria-label="Next featured potato" onClick={()=>select(index+1)}>›</button>
  </div>
  <div className="ph-featured-caption" aria-live={running?"off":"polite"}><div><p className="eyebrow">SIGNATURE SPOTLIGHT</p><h2>{slide.title}.</h2><p>{slide.description}</p></div><strong>{slide.price} <small>standard base price</small></strong></div>
  <div className="ph-showcase-controls"><div className="ph-showcase-dots" role="group" aria-label="Choose featured potato">{slides.map((s,i)=><button type="button" key={s.key} aria-label={"Show "+s.title} aria-pressed={i===index} onClick={()=>select(i)}><span/></button>)}</div>{!reduced&&<button className="ph-showcase-pause" type="button" onClick={()=>setPaused(p=>!p)} aria-label={paused?"Play slideshow":"Pause slideshow"}>{paused?"▶ Play":"Ⅱ Pause"}</button>}</div>
 </div>;
}

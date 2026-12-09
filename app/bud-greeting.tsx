"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {CharacterArt} from "./brand-art";
type Welcome={title:string;body:string;revision:number};
export default function BudGreeting({welcome,menuHref}:{welcome:Welcome;menuHref:string}){
 const [open,setOpen]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLElement>(null),timer=useRef<number|null>(null);
 const key="pothead:bud-welcome:"+welcome.revision;
 useEffect(()=>{let seen=false;try{seen=sessionStorage.getItem(key)==="seen";}catch{}if(seen)return;timer.current=window.setTimeout(()=>{try{sessionStorage.setItem(key,"seen");}catch{}setOpen(true);timer.current=null;},650);return()=>{if(timer.current!==null)window.clearTimeout(timer.current);};},[key]);
 function show(){if(timer.current!==null){window.clearTimeout(timer.current);timer.current=null;}try{sessionStorage.setItem(key,"seen");}catch{}setOpen(true);requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>(".ph-bud-close")?.focus());}
 function close(){const restore=panel.current?.contains(document.activeElement);setOpen(false);if(restore)requestAnimationFrame(()=>trigger.current?.focus());}
 return <div className="ph-bud-popup-root"><button ref={trigger} className="ph-bud-reopen" type="button" aria-expanded={open} aria-controls={open?"bud-welcome-popup":undefined} onClick={()=>open?close():show()}><span>{open?"Hide welcome":"Welcome message"}</span></button>
  {open&&<aside ref={panel} id="bud-welcome-popup" className="ph-bud-popup" aria-labelledby="bud-popup-title" onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();close();}}}><button type="button" className="ph-bud-close" aria-label="Dismiss Bud welcome" onClick={close}>×</button><div className="ph-bud-popup-art"><CharacterArt id="bud"/><span aria-hidden="true">✦</span></div><div className="ph-bud-popup-copy"><p className="eyebrow ph-bud-popup-kicker">A MESSAGE FROM BUD</p><h2 id="bud-popup-title">{welcome.title}</h2><p>{welcome.body}</p><div className="ph-bud-popup-actions"><Link className="ph-primary" href={menuHref} onClick={close}>Get loaded <span aria-hidden="true">→</span></Link><button className="ph-bud-later" type="button" onClick={close}>Maybe later</button></div></div></aside>}
 </div>;
}

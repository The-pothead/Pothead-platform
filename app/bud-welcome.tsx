"use client";
import {useState} from "react";
import {CharacterArt} from "./brand-art";
export default function BudWelcome({phrase}:{phrase:string}){
 const [index,setIndex]=useState(0);
 const messages=[phrase,"A plain potato? Not on my watch.","Go on. Get a little loaded.","The crew's waiting for you."];
 return <div className="ph-bud-welcome"><button type="button" className="ph-bud-tap" aria-label="Ask Bud for another message" onClick={()=>setIndex(i=>(i+1)%messages.length)}><span className="ph-bud-halo" aria-hidden="true"/><span className="ph-bud-spark ph-bud-spark-one" aria-hidden="true">✦</span><span className="ph-bud-spark ph-bud-spark-two" aria-hidden="true">✧</span><span className="ph-bud-art-motion" key={index}><CharacterArt id="bud"/></span><span className="ph-bud-tap-label">TAP BUD <span aria-hidden="true">↗</span></span></button><div className="ph-bud-bubble"><p className="eyebrow">BUD THE SPUD</p><p aria-live="polite">{messages[index]}</p></div></div>;
}

"use client";
import {CharacterArt} from "../brand-art";
import {useRef,useState} from "react";
import {CHARACTERS,type CharacterId} from "../../lib/characters";
import {PLACEMENTS,PLACEMENT_LABELS,BUD_WELCOME_KEY,defaultBudWelcome,charactersForPlacement,profileDefaults,readOwnerBrand,parseBrandCommand,campaignKey,brandEditorError,type BrandRecord,type BrandKind,type BrandStatus,type ProfileFields,type PromotionFields,type Placement,type BrandPayload,type BrandCommand} from "../../lib/brand-content";
const freshPromotion=():PromotionFields=>({title:"",body:"",character:"bud",placement:"homepage"});
const utcInput=(v:string|null)=>v?new Date(v).toISOString().slice(0,16):"";
const utcDate=(v:string)=>v?new Date(v+"Z").toISOString():null;
const previewCentral=(v:string)=>{try{return central(utcDate(v));}catch{return "Invalid date";}};
const central=(v:string|null)=>v?new Date(v).toLocaleString("en-US",{timeZone:"America/Chicago",dateStyle:"medium",timeStyle:"short"})+" CT":"Unscheduled";
async function send(body:BrandCommand){const r=await fetch("/api/owner/brand",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(15000)});const b=await r.json();if(!r.ok||!b.ok)throw Error(b.code??"PH_REQUEST_FAILED");return b.result;}
export default function BrandManager({drops}:{drops:{id:string;label:string}[]}){
 const [records,setRecords]=useState<BrandRecord[]|null>(null),[kind,setKind]=useState<BrandKind>("profile"),[key,setKey]=useState("bud"),[revision,setRevision]=useState(0),[status,setStatus]=useState<BrandStatus>("draft"),[payload,setPayload]=useState<BrandPayload>(()=>profileDefaults("bud")),[starts,setStarts]=useState(""),[ends,setEnds]=useState(""),[drop,setDrop]=useState(""),[order,setOrder]=useState(0),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[message,setMessage]=useState(""),[pending,setPending]=useState<BrandCommand|null>(null);
 const lock=useRef(false);
 const [welcomeSelected,setWelcomeSelected]=useState(false);
 const locked=busy||!!pending;
 function apply(row:BrandRecord|undefined,k:BrandKind,id:string){setWelcomeSelected(k==="promotion"&&id===BUD_WELCOME_KEY);setKind(k);setKey(id);setRevision(row?.revision??0);setStatus(row?.status??"draft");setPayload(row?.payload??(k==="profile"?profileDefaults(id as CharacterId):id===BUD_WELCOME_KEY?defaultBudWelcome():freshPromotion()));setStarts(utcInput(row?.starts_at??null));setEnds(utcInput(row?.ends_at??null));setDrop(row?.drop_id??"");setOrder(row?.display_order??0);setDirty(false);}
 function choose(k:BrandKind,id:string){if(locked||dirty&&!window.confirm("Discard unsaved changes?"))return;apply(records?.find(r=>r.kind===k&&r.key===id),k,id);setMessage("");}
 async function load(){if(lock.current||pending||dirty&&!window.confirm("Discard unsaved changes?"))return;lock.current=true;setBusy(true);setMessage("");try{const rows=readOwnerBrand(await send({action:"read"}));setRecords(rows);apply(rows.find(r=>r.kind==="profile"&&r.key==="bud"),"profile","bud");}catch{setMessage("Brand content could not be loaded. Preview storage may not be installed yet.");}finally{lock.current=false;setBusy(false);}}
 function patch(field:string,value:string){setPayload(p=>({...p,[field]:value}));setDirty(true);}
 async function save(next:BrandStatus){
  if(lock.current||!records)return;
  let cmd:BrandCommand;
  try{
   if(pending)cmd=pending;
   else{
    const start=kind==="profile"?null:utcDate(starts),end=kind==="profile"?null:utcDate(ends);
    const problem=brandEditorError(kind,payload,start,end,kind==="profile"?0:order);
    if(problem){setMessage(problem);return;}
    const request=crypto.randomUUID();
    const id=kind==="promotion"&&revision===0?campaignKey((payload as PromotionFields).title,request,key):key;
    if(kind==="promotion"&&id===BUD_WELCOME_KEY&&!welcomeSelected){setMessage("Use the Bud welcome popup editor for this reserved campaign identifier.");return;}
    if(kind==="promotion"&&revision===0&&records.some(r=>r.kind===kind&&r.key===id)){setMessage("This campaign key already exists. Select that campaign or leave the key blank to create a new one.");return;}
    cmd=parseBrandCommand({action:"save",request,kind,key:id,expected:revision,status:next,payload,starts:start,ends:end,drop:kind==="profile"?null:drop||null,order:kind==="profile"?0:order});
   }
  }catch{setMessage("Could not prepare the save. Check dates and field lengths, or reload this page.");return;}
  if(cmd.action!=="save")return;
  // Explicit Publish/Archive buttons are the action confirmation; avoid mobile dialog suppression.

  lock.current=true;setBusy(true);setMessage("");setPending(cmd);
  try{const [saved]=readOwnerBrand({previewOnly:true,records:[await send(cmd)]});if(saved.kind!==cmd.kind||saved.key!==cmd.key||saved.revision!==cmd.expected+1||saved.status!==cmd.status)throw Error("PH_REQUEST_FAILED");setRecords(rows=>[...(rows??[]).filter(r=>r.kind!==saved.kind||r.key!==saved.key),saved]);apply(saved,saved.kind,saved.key);setPending(null);setMessage("Saved · "+saved.status+" · revision "+saved.revision);}
  catch(e){const code=e instanceof Error?e.message:"";if(["PH_INVALID_BRAND_CONTENT","PH_BRAND_CONTENT_CONFLICT","PH_BRAND_CONTENT_LIMIT","PH_OWNER_REQUIRED","PH_PREVIEW_DISABLED","PH_IDEMPOTENCY_CONFLICT"].includes(code))setPending(null);setMessage(code==="PH_BRAND_CONTENT_CONFLICT"?"Another revision was saved. Reload before editing.":code==="PH_INVALID_BRAND_CONTENT"?"The server rejected the campaign fields. Check the title, message, dates and placement.":code==="PH_OWNER_REQUIRED"?"Your owner session expired. Sign in again.":code==="PH_BRAND_CONTENT_LIMIT"?"The campaign limit has been reached.":code==="PH_PREVIEW_DISABLED"?"Preview content storage is disabled.":code==="PH_IDEMPOTENCY_CONFLICT"?"The request conflicts with an earlier save. Reload before editing.":"Save could not be verified. Retry the unchanged request if available.");}
  finally{lock.current=false;setBusy(false);}
 }
 const profile=payload as ProfileFields,promo=payload as PromotionFields,isWelcome=kind==="promotion"&&welcomeSelected;
 return <section className="owner-card ph-brand-manager"><h2>Brand content</h2><p className="muted">Manage the storefront’s characters and campaigns. Menu prices, stock and drop publication are separate.</p><button className="owner-secondary" disabled={locked} onClick={()=>void load()}>Load brand content</button>{!records&&message&&<p role="status">{message}</p>}
 {records&&<><nav className="owner-queue-tabs" aria-label="Brand workspace"><button aria-pressed={kind==="profile"} disabled={locked} onClick={()=>choose("profile","bud")}>Character profiles</button><button aria-pressed={kind==="promotion"&&!isWelcome} disabled={locked} onClick={()=>choose("promotion","")}>Promotions &amp; Secret Stash</button><button aria-pressed={isWelcome} disabled={locked} onClick={()=>choose("promotion",BUD_WELCOME_KEY)}>Bud welcome popup</button></nav>
 <div className="ph-brand-editor-grid"><div className="ph-brand-editor-list">{kind==="profile"?CHARACTERS.map(c=><button key={c.id} disabled={locked} aria-pressed={key===c.id} onClick={()=>choose("profile",c.id)}>{c.name}</button>):<><button disabled={locked} onClick={()=>choose("promotion","")}>New campaign</button>{records.filter(r=>r.kind==="promotion"&&r.key!==BUD_WELCOME_KEY).map(r=><button key={r.key} disabled={locked} aria-pressed={key===r.key} onClick={()=>choose("promotion",r.key)}>{(r.payload as PromotionFields).title} · {r.status}</button>)}</>}</div>
 <div className="ph-brand-editor">{isWelcome&&<div className="owner-welcome-editor-note"><h3>Homepage welcome popup</h3><p>Edit Bud’s greeting, preview the message, and publish it when ready. It appears once per browsing session for each published revision. Archiving restores the default greeting.</p></div>}<div className="owner-editor-state"><span>Revision {revision||"not saved"}</span><span>{status}</span><span>{dirty?"Unsaved edits":pending?"Save verification pending":"No unsaved edits"}</span></div><section className="owner-brand-preview" aria-label="Content draft preview"><p className="eyebrow">CONTENT PREVIEW · NOT A PUBLICATION</p><div className="owner-brand-preview-body"><CharacterArt id={kind==="profile"?key as CharacterId:promo.character}/><div><h3>{kind==="profile"?profile.name:promo.title||"Campaign title"}</h3><p>{kind==="profile"?profile.phrase:promo.body||"Your message will appear here."}</p><small>{kind==="profile"?"Character profile":isWelcome?"Bud’s homepage welcome":PLACEMENT_LABELS[promo.placement]}</small></div></div></section><fieldset disabled={locked}>
 {kind==="profile"?<><label>Display name<input maxLength={80} value={profile.name} onChange={e=>patch("name",e.target.value)}/></label><label>Signature phrase<input maxLength={160} value={profile.phrase} onChange={e=>patch("phrase",e.target.value)}/></label><label>Personality<textarea maxLength={240} value={profile.personality} onChange={e=>patch("personality",e.target.value)}/></label><label>Character story<textarea maxLength={480} value={profile.story} onChange={e=>patch("story",e.target.value)}/></label></>:<>
 {!isWelcome&&<details><summary>Campaign identifier (optional)</summary><label>Campaign key<input aria-label="Campaign key" maxLength={80} disabled={revision>0} value={key} onChange={e=>{setKey(e.target.value);setDirty(true);}} placeholder="Automatically generated from title"/></label></details>}
 <label>Title<input maxLength={100} value={promo.title} onChange={e=>patch("title",e.target.value)}/></label><label>Message<textarea aria-label="Message" maxLength={480} value={promo.body} onChange={e=>patch("body",e.target.value)}/></label>
 {!isWelcome&&<><label>Placement<select aria-label="Placement" value={promo.placement} onChange={e=>{const placement=e.target.value as Placement;setPayload({...promo,placement,character:charactersForPlacement(placement)[0]});setDirty(true);}}>{PLACEMENTS.map(p=><option key={p} value={p}>{PLACEMENT_LABELS[p]}</option>)}</select></label>
 <label>Character<select aria-label="Character" value={promo.character} onChange={e=>patch("character",e.target.value)}>{CHARACTERS.filter(c=>charactersForPlacement(promo.placement).includes(c.id)).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label>Associated drop (optional)<select aria-label="Associated drop (optional)" value={drop} onChange={e=>{setDrop(e.target.value);setDirty(true);}}><option value="">None</option>{drop&&!drops.some(d=>d.id===drop)&&<option value={drop}>Previously linked drop</option>}{drops.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
 <label>Start (UTC, optional)<input type="datetime-local" value={starts} onChange={e=>{setStarts(e.target.value);setDirty(true);}}/></label><label>End (UTC, optional)<input type="datetime-local" value={ends} onChange={e=>{setEnds(e.target.value);setDirty(true);}}/></label><p className="muted">Central time: {previewCentral(starts)} – {previewCentral(ends)}</p>
 <label>Display order<input type="number" min={0} max={1000} step={1} value={order} onChange={e=>{setOrder(Number(e.target.value));setDirty(true);}}/></label></>}</>}
 </fieldset><p className="muted">Drafts preserve the previous publication. Publishing replaces it; archiving removes it from view. Approved artwork only.</p>
 {pending?<button className="cta" disabled={busy} onClick={()=>void save(status)}>Retry unchanged save</button>:<div className="ph-brand-editor-actions"><button disabled={busy} onClick={()=>void save("draft")}>Save draft</button><button className="cta" disabled={busy} onClick={()=>void save("published")}>Publish content</button><button disabled={busy||revision===0} onClick={()=>void save("archived")}>Archive content</button></div>}
 {message&&<p role="status" className="notice">{message}</p>}
 </div></div></>}
 </section>;
}

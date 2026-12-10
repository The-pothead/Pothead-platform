"use client";
import {useEffect,useRef,useState} from "react";
import {recipeProductPhoto,extraProductPhotos,drinksPhoto,dessertPhoto} from "../../lib/product-media";
import ProductPhotoFrame from "../product-photo-frame";
import IngredientThumbnail from "../ingredient-thumbnail";
import {ingredientPhotos} from "../../lib/product-media";
import {NAVIGATION_CHECK} from "../explore-nav";
import {MascotPortrait,CharacterMomentPanel} from "../brand-art";
import {soldOutCharacterMoment} from "../../lib/characters";
import KitchenRehearsal from "./kitchen-rehearsal";
import CustomerCheckoutFlow from "../checkout/customer-checkout-flow";
import type {CustomerMenuHints} from "../../lib/customer-checkout-ui";
import {customerBagKey,encodeCustomerBag,restoreCustomerBag} from "../../lib/customer-bag-session";
import {BASE_CATALOG,CATEGORY_ORDER,DEMO_AVAILABILITY,newPotato,quotePotato,quoteBag,emptyExtras,experimentLabel,recipe as findRecipe,topping as findTopping,dollars,paidCount,replacementOptions as findReplacements} from "../../lib/menu-v2";
import type {SnapshotMenu} from "../../lib/menu-v2-snapshot";
import type {PotatoDraft,Portion,Slot,Extras} from "../../lib/menu-v2";

const portions:readonly Portion[]=["none","light","regular","extra"];
export default function MenuBuilder({snapshot,customer}:{snapshot?:SnapshotMenu;customer?:CustomerMenuHints}){
 const catalog=snapshot?.catalog??BASE_CATALOG,available=snapshot?.availability??DEMO_AVAILABILITY;
 const {recipes:RECIPES,toppings:TOPPINGS,sides:SIDES,drinks:DRINKS,comboCents:COMBO_CENTS,containerCents:CONTAINER_CENTS,paidLimit:PAID_LIMIT}=catalog;
 const recipe=(key:string)=>findRecipe(key,catalog),topping=(key:string)=>findTopping(key,catalog),replacementOptions=(slot:string)=>findReplacements(slot,catalog);
 const bagLimit=Math.min(4,available.dropCapacity??4);
 const [bag,setBag]=useState<PotatoDraft[]>([]),[extras,setExtras]=useState<Extras>(emptyExtras),[draft,setDraft]=useState<PotatoDraft|null>(null),[editIndex,setEditIndex]=useState<number|null>(null),[view,setView]=useState<"menu"|"customize"|"review"|"checkout">("menu"),[error,setError]=useState("");
 const heading=useRef<HTMLHeadingElement>(null);
 const storageKey=customer?customerBagKey(catalog.version):null;
 const [bagReady,setBagReady]=useState(!storageKey),[bagNotice,setBagNotice]=useState("");
 const handedOff=useRef(false);
 useEffect(()=>{
  if(!storageKey||!customer)return;
  let cancelled=false;
  queueMicrotask(()=>{
   if(cancelled)return;
   try{
    const raw=sessionStorage.getItem(storageKey);
    if(raw){
     const restored=restoreCustomerBag(raw,catalog.version,available,catalog,customer.stock);
     if(restored){setBag(restored.potatoes);setExtras(restored.extras);setBagNotice("Your bag is saved for this visit.");}
     else{sessionStorage.removeItem(storageKey);setBagNotice("Your previous bag is no longer available. Build a fresh one from this menu.");}
    }
   }catch{/* Storage is optional; ordering still works. */}
   setBagReady(true);
  });
  return()=>{cancelled=true;};
 },[storageKey,customer,catalog,available]);
 const savedBag=storageKey?encodeCustomerBag(catalog.version,bag,extras):null;
 useEffect(()=>{
  if(!storageKey||!bagReady||handedOff.current)return;
  try{if(savedBag)sessionStorage.setItem(storageKey,savedBag);else sessionStorage.removeItem(storageKey);}catch{/* keep in-memory bag */}
 },[storageKey,bagReady,savedBag,view]);
 useEffect(()=>{
  const guard=(event:Event)=>{
   if(draft!==null||view==="checkout"){event.preventDefault();return;}
   if(!bag.length)return;
   try{if(storageKey&&savedBag&&!handedOff.current&&sessionStorage.getItem(storageKey)===savedBag)return;}catch{/* fall through */}
   event.preventDefault();
  };
  window.addEventListener(NAVIGATION_CHECK,guard);return()=>window.removeEventListener(NAVIGATION_CHECK,guard);
 },[bag.length,draft,view,storageKey,savedBag]);
 function handOffBag(){
  handedOff.current=true;
  if(storageKey)try{sessionStorage.removeItem(storageKey);}catch{/* storage unavailable */}
 }
 function go(next:typeof view){setView(next);setError("");requestAnimationFrame(()=>heading.current?.focus());}
 function start(key:string,index:number|null=null){setDraft(index===null?newPotato(key,catalog,available):structuredClone(bag[index]));setEditIndex(index);go("customize");}
 function patchSlot(slot:string,changes:Partial<Slot>){setDraft(d=>d?{...d,slots:d.slots.map(s=>s.slot===slot?{...s,...changes}:s)}:d);}
 const currentRecipe=draft?recipe(draft.recipeKey):null;
 const count=draft?paidCount(draft):0;
 const hasCombo=!!available.dessert&&(!customer||customer.stock.dessertAvailable)&&DRINKS.some(d=>d.combo);
 const activeSlots=draft?.slots.filter(s=>s.portion!=="none").length??0;
 let quote:ReturnType<typeof quotePotato>|null=null,bagQuote:ReturnType<typeof quoteBag>|null=null,quoteError="";
 try{if(draft)quote=quotePotato(draft,available,catalog);}catch(e){quoteError=e instanceof Error?e.message:"Invalid selections";}
 try{if(bag.length)bagQuote=quoteBag(bag,extras,available,catalog);}catch(e){quoteError=e instanceof Error?e.message:"Invalid bag";}
 function commit(){if(!draft||!quote)return;const next=editIndex===null?[...bag,draft]:bag.map((p,i)=>i===editIndex?draft:p);try{quoteBag(next,extras,available,catalog);setBag(next);setDraft(null);setEditIndex(null);go("review");}catch(e){setError(e instanceof Error?e.message:"Unable to update bag");}}
 function remove(index:number){const next=bag.filter((_,i)=>i!==index);setBag(next);if(!next.length){setExtras(emptyExtras());go("menu");}}
 function changeExtra(group:keyof Extras,key:string,delta:number){setExtras(p=>({...p,[group]:{...p[group],[key]:Math.max(0,(p[group][key]??0)+delta)}}));}
 function closeBuilder(){setDraft(null);setEditIndex(null);go(editIndex!==null?"review":"menu");}
 const signatures=RECIPES.filter(r=>r.experimentNumber===undefined&&r.key!=="build_your_own"),buildYourOwn=RECIPES.filter(r=>r.experimentNumber===undefined&&r.key==="build_your_own"),experiments=RECIPES.filter(r=>r.experimentNumber!==undefined);
 function cards(items:typeof RECIPES){return <div className="ph-menu-card-grid">{items.map(r=>{
  const soldOut=!!customer&&(!customer.stock.potatoAvailable||customer.stock.soldOutRecipes.includes(r.key));
  const atBagLimit=bag.length>=bagLimit,atItemLimit=bag.filter(p=>p.recipeKey===r.key).length>=(available.itemLimits?.[r.key]??bagLimit);
  const disabled=soldOut||atBagLimit||atItemLimit;
  const photo=recipeProductPhoto(r);
  return <article className="ph-menu-card ph-discovery-card" key={r.key} data-sold-out={soldOut} data-photo={!!photo}>
   {photo&&<ProductPhotoFrame photo={photo} className="ph-menu-product-photo"/>}
   <div className="ph-menu-card-copy"><div className="ph-menu-card-meta"><span>{r.experimentNumber!==undefined?experimentLabel(r.experimentNumber):r.key==="build_your_own"?"YOUR CREATION":"SIGNATURE POTATO"}</span>{soldOut&&<span className="ph-menu-stock-label">Sold out</span>}</div>
    <h2>{r.label}</h2>{r.description&&<p>{r.description}</p>}<p>{Object.keys(r.slots).filter(k=>k!=="butter").map(k=>topping(k)?.label).join(" · ")||"Your choice of toppings."}</p>
    <div className="ph-menu-card-price"><strong>{dollars(r.priceCents)}</strong><small>Base price</small></div>
   </div>
   <button className="cta" disabled={disabled} onClick={()=>start(r.key)} aria-label={"Customize "+r.label}>{soldOut?"Sold out":atBagLimit?"Bag full":atItemLimit?"Item limit reached":<>Customize <span aria-hidden="true">→</span></>}</button>
  </article>;
 })}</div>;}
 if(view==="checkout"&&customer&&bagQuote)return <CustomerCheckoutFlow request={{dropId:catalog.version.split(":")[0],version:catalog.version,potatoes:bag,extras}} hints={customer} localSubtotal={bagQuote.subtotalCents} onBack={()=>{handedOff.current=false;go("review");}} onReservationAttempt={handOffBag}/>;
 if(!bagReady)return <div className="ph-menu-builder" aria-busy="true"><p role="status">Getting your menu ready…</p></div>;
 return <div className="ph-menu-builder">
  <div className="ph-menu-top"><div><p className="eyebrow">{snapshot?snapshot.label:"THE POTHEAD / MENU V2"}</p><h1 ref={heading} tabIndex={-1}>{view==="menu"?"Pick your potato.":view==="customize"?currentRecipe?.label:"Your bag."}</h1></div>{view!=="customize"&&<MascotPortrait characterId={view==="menu"?"bud":"betty-baker"}/>}</div>
  <p className="ph-test-note">{customer?"Sandbox ordering · fictional contact details and Stripe test cards only.":"Menu preview · no order or payment will be submitted. Prices before tax. Allergen verification pending."}</p>
  {bagNotice&&<p className="ph-feedback" role="status">{bagNotice}</p>}
  {view==="menu"&&bag.length>0&&<button className="ph-secondary" onClick={()=>go("review")}>View saved bag ({bag.length}) · {bagQuote?dollars(bagQuote.subtotalCents):"Review"}</button>}
  <nav className="ph-menu-progress" aria-label="Menu builder progress"><span data-current={view==="menu"}>01 · Choose</span><span data-current={view==="customize"}>02 · Customize</span><span data-current={view==="review"}>03 · Review</span></nav>
  {view==="menu"&&<><nav className="ph-menu-categories" aria-label="Menu categories">{signatures.length>0&&<a href="#signature-menu-heading">Signatures</a>}{buildYourOwn.length>0&&<a href="#build-menu-heading">Build your own</a>}{experiments.length>0&&<a href="#lab-menu-heading">Spud Lab</a>}</nav>{signatures.length>0&&<section className="ph-menu-category" aria-labelledby="signature-menu-heading"><div className="ph-menu-category-title"><p className="eyebrow">THE SIGNATURE SERIES</p><h2 id="signature-menu-heading" tabIndex={-1}>Find your favorite.</h2></div>{cards(signatures)}</section>}{buildYourOwn.length>0&&<section className="ph-menu-category ph-menu-build-category" aria-labelledby="build-menu-heading"><div className="ph-menu-category-title"><p className="eyebrow">MAKE IT YOURS</p><h2 id="build-menu-heading" tabIndex={-1}>Build your own.</h2></div>{cards(buildYourOwn)}</section>}{experiments.length>0&&<section className="ph-lab-menu ph-menu-category" aria-labelledby="lab-menu-heading"><div className="ph-section-lockup"><div><p className="eyebrow">DR. MASH’S LABORATORY</p><h2 id="lab-menu-heading" tabIndex={-1}>The Spud Lab</h2></div><MascotPortrait characterId="dr-mash"/></div>{cards(experiments)}</section>}{customer&&(()=>{const moment=soldOutCharacterMoment(RECIPES.map(r=>r.key),customer.stock.soldOutRecipes,customer.stock.potatoAvailable);return moment&&<CharacterMomentPanel moment={moment}/>;})()}<p className="ph-menu-disclosure">One jumbo baked potato · prepared with bacon grease · includes butter choice, utensils and napkins. Representative and ingredient photos illustrate flavors; check the recipe for actual included toppings.</p>{bag.length>0&&<div className="ph-menu-bag-bar"><div><strong>{bag.length} {bag.length===1?"potato":"potatoes"}</strong><small>{bagQuote?dollars(bagQuote.subtotalCents)+" before tax":"Review selections"}</small></div><button className="cta" onClick={()=>go("review")}>View bag ({bag.length}) · {bagQuote&&dollars(bagQuote.subtotalCents)}</button></div>}</>}
  {view==="customize"&&draft&&currentRecipe&&<>
   <button className="ph-back" onClick={closeBuilder}>← {editIndex===null?"Menu":"Bag"}</button>
   <div className="ph-menu-custom-grid ph-customizer"><div>
    <div className="ph-build-intro"><div><p className="eyebrow">YOUR POTATO · YOUR RULES</p><h2>Make it yours.</h2><p>Choose your portions, add your favorites, then make it a combo.</p></div><MascotPortrait characterId="betty-baker"/></div>
    <nav className="ph-build-jump" aria-label="Customize sections"><a href="#build-portions">01 · Your build</a><a href="#build-toppings">02 · Toppings</a>{hasCombo&&<a href="#build-combo">03 · Combo</a>}<a href="#build-notes">Notes</a></nav>
    <section className="ph-custom-section ph-build-stage" id="build-portions" aria-labelledby="build-portions-heading"><div className="ph-build-stage-heading"><span aria-hidden="true">01</span><div><h2 id="build-portions-heading">Your build</h2><p>{activeSlots} of {draft.slots.length} included ingredients selected</p></div></div><p className="ph-menu-disclosure">All potatoes are prepared with bacon grease. Ingredients and allergens must be verified before launch.</p><p className="ph-ingredient-disclosure">Ingredient photos are representative. Some show related ingredients or sauces, not our exact preparation.</p>
    {draft.slots.map(s=>{const t=topping(s.ingredient)!;const swaps=replacementOptions(s.slot);return <article className="ph-custom-row ph-ingredient-card" key={s.slot} data-removed={s.portion==="none"}><div className="ph-custom-name"><div className="ph-included-identity"><IngredientThumbnail ingredientKey={t.key}/><div><h3>{t.label}</h3><small>{s.portion==="none"?"Removed":s.portion==="extra"?"Extra · +"+dollars(t.priceCents):s.portion==="light"?"Light portion":"Included · regular portion"}</small>{ingredientPhotos[t.key]?.reference&&<span className="ph-ingredient-reference">Reference photo</span>}</div></div>{s.portion!=="none"&&<button type="button" className="ph-side-toggle" aria-pressed={s.side} onClick={()=>patchSlot(s.slot,{side:!s.side})}>{s.side?"✓ On the side":"On the side +"+dollars(CONTAINER_CENTS)}</button>}</div>
    {swaps.length>1&&<label className="ph-swap-label">{s.slot==="butter"?"Butter choice":"Swap (same category)"}<select aria-label={s.slot==="butter"?"Butter choice":"Swap "+t.label+" (same category)"} value={s.ingredient} onChange={e=>patchSlot(s.slot,{ingredient:e.target.value})}>{swaps.map(x=><option key={x.key} value={x.key} disabled={!available.ingredientKeys.includes(x.key)||!!customer?.stock.soldOutToppings.includes(x.key)||draft.slots.some(o=>o.slot!==s.slot&&o.ingredient===x.key)||draft.addons.some(o=>o.ingredient===x.key)}>{x.label}</option>)}</select></label>}
    <div className="ph-portion-buttons" role="group" aria-label={t.label+" portion"}>{portions.map(p=><button key={p} aria-pressed={s.portion===p} disabled={p==="extra"&&count>=PAID_LIMIT&&s.portion!=="extra"} onClick={()=>patchSlot(s.slot,{portion:p,...(p==="none"?{side:false}:{})})}><span>{p[0].toUpperCase()+p.slice(1)}</span>{p==="extra"&&<small>+{dollars(t.priceCents)}</small>}</button>)}</div></article>})}
    </section>
    <section className="ph-custom-section ph-build-stage" id="build-toppings" aria-labelledby="build-toppings-heading"><div className="ph-build-stage-heading"><span aria-hidden="true">02</span><div><h2 id="build-toppings-heading">Load it up</h2><p>Extra portions and added toppings share the same limit.</p></div></div><div className="ph-paid-meter"><div><strong aria-live="polite">{count}/{PAID_LIMIT} paid extras</strong><small>{Math.max(0,PAID_LIMIT-count)} remaining</small></div><progress aria-label="Paid toppings used" value={count} max={Math.max(1,PAID_LIMIT)}/></div><div className="ph-addon-jump" aria-label="Topping categories">{CATEGORY_ORDER.map((c,i)=><a key={c} href={"#topping-category-"+i}>{c}</a>)}</div>
    {CATEGORY_ORDER.map((category,index)=><section key={category} id={"topping-category-"+index} className="ph-topping-group"><h3>{category}</h3><div className="ph-addon-grid">{TOPPINGS.filter(t=>t.category===category&&available.ingredientKeys.includes(t.key)&&!draft.slots.some(s=>s.ingredient===t.key)).map(t=>{const chosen=draft.addons.find(x=>x.ingredient===t.key),soldOut=!!customer?.stock.soldOutToppings.includes(t.key);return <div className="ph-addon ph-visual-addon" key={t.key} data-selected={!!chosen} data-sold-out={soldOut}><button aria-pressed={!!chosen} disabled={!chosen&&(count>=PAID_LIMIT||soldOut)} onClick={()=>setDraft(d=>d?{...d,addons:chosen?d.addons.filter(x=>x.ingredient!==t.key):[...d.addons,{ingredient:t.key,side:false}]}:d)}><span className="ph-addon-visual"><IngredientThumbnail ingredientKey={t.key}/><strong className="ph-addon-selection" aria-hidden="true">{chosen?"✓":"+"}</strong></span><span className="ph-addon-description">{t.label}<small>+{dollars(t.priceCents)}</small>{soldOut&&<small className="ph-addon-status">Sold out</small>}{chosen&&!soldOut&&<small className="ph-addon-status">Selected</small>}{ingredientPhotos[t.key]?.reference&&<span className="ph-ingredient-reference">Reference photo</span>}</span></button>{chosen&&<button className="ph-side-toggle" aria-pressed={chosen.side} onClick={()=>setDraft(d=>d?{...d,addons:d.addons.map(x=>x.ingredient===t.key?{...x,side:!x.side}:x)}:d)}>{chosen.side?"✓ On the side":"On the side +"+dollars(CONTAINER_CENTS)}</button>}</div>})}</div></section>)}
    </section>
    {hasCombo&&<section className="ph-custom-section ph-build-stage ph-build-combo" id="build-combo" aria-labelledby="build-combo-heading"><div className="ph-build-stage-heading"><span aria-hidden="true">03</span><div><h2 id="build-combo-heading">Make it a combo</h2><p>One eligible drink + {available.dessert?.label??"weekly dessert"}</p></div><strong className="ph-combo-price">+{dollars(COMBO_CENTS)}</strong></div><ProductPhotoFrame photo={dessertPhoto} className="ph-combo-food-photo" sizes="(max-width: 700px) 80vw, 36vw" label="Dessert example · weekly selection varies"/><div className="ph-combo-options"><label><input type="radio" name="combo" checked={draft.comboDrink===null} onChange={()=>setDraft(d=>d?{...d,comboDrink:null}:d)}/> Potato only</label>{DRINKS.filter(d=>d.combo).map(d=><label key={d.key}><input type="radio" name="combo" disabled={!!customer?.stock.soldOutDrinks.includes(d.key)} checked={draft.comboDrink===d.key} onChange={()=>setDraft(p=>p?{...p,comboDrink:d.key}:p)}/><span>{d.label}<small>{d.size}</small></span></label>)}</div></section>}
    <section className="ph-custom-section ph-build-stage" id="build-notes"><label>Special instructions <small>(optional)</small><textarea maxLength={500} rows={3} value={draft.notes} onChange={e=>setDraft(d=>d?{...d,notes:e.target.value}:d)}/></label><small className="muted">Notes cannot add unpaid toppings or override allergen or availability rules.</small></section>
   </div><aside className="ph-builder-summary ph-customizer-summary" aria-label="Customized potato total"><h2>{currentRecipe.label}</h2><p className="ph-customizer-summary-kicker">YOUR CUSTOM BUILD</p><dl><div><dt>Base</dt><dd>{dollars(currentRecipe.priceCents)}</dd></div><div><dt>Paid toppings</dt><dd>{quote?dollars(quote.toppingCents):"—"}</dd></div><div><dt>Side containers {quote?.containers??0} × {dollars(CONTAINER_CENTS)}</dt><dd>{quote?dollars(quote.containerCents):"—"}</dd></div><div><dt>Combo</dt><dd>{quote?dollars(quote.comboCents):"—"}</dd></div><div className="ph-builder-total"><dt>Subtotal</dt><dd aria-live="polite">{quote?dollars(quote.subtotalCents):"—"}</dd></div></dl>{(error||quoteError)&&<p role="alert">{error||quoteError}</p>}<button className="cta" disabled={!quote} onClick={commit}>{editIndex===null?"Add to bag":"Save changes"}{quote?" · "+dollars(quote.subtotalCents):""}</button></aside></div>
  </>}
  {view==="review"&&<div className="ph-menu-custom-grid ph-bag-review"><div><div className="ph-bag-intro"><div><p className="eyebrow">BETTY’S COUNTER</p><h2>Lookin’ loaded.</h2><p>{bag.length} {bag.length===1?"potato":"potatoes"} in your bag. Review your build before pickup.</p></div><MascotPortrait characterId="betty-baker"/></div><section className="ph-custom-section ph-bag-items"><div className="ph-custom-title"><h2>Customized potatoes</h2><button disabled={bag.length>=bagLimit} onClick={()=>go("menu")}>+ Add another</button></div>{bag.map((p,i)=>{const q=quotePotato(p,available,catalog),r=recipe(p.recipeKey),photo=r?recipeProductPhoto(r):null;const changes=p.slots.filter(s=>s.portion!=="regular"||s.side||s.ingredient!==s.slot);return <article className="ph-custom-row ph-bag-item" key={i}><div className="ph-bag-item-head">{photo&&<ProductPhotoFrame photo={photo} className="ph-bag-food-photo" sizes="96px" label={photo.kind==="ingredient"?"Ingredient example":"Recipe reference"}/>}<div className="ph-bag-item-identity"><small>POTATO {String(i+1).padStart(2,"0")}</small><h3>{r?.label}</h3><strong>{dollars(q.subtotalCents)}</strong></div></div>
 {changes.length>0&&<div className="ph-bag-changes"><span>YOUR CUSTOMIZATIONS</span><ul>{changes.map(s=><li key={s.slot}>{topping(s.ingredient)?.label}: {s.portion}{s.side?" · on the side":""}{s.ingredient!==s.slot?" · swapped":""}</li>)}</ul></div>}
 {p.addons.length>0&&<p className="ph-bag-added">Added: {p.addons.map(s=>topping(s.ingredient)?.label+(s.side?" (on side)":"")).join(", ")}</p>}
 {q.combo&&<p className="ph-bag-combo">Combo · {DRINKS.find(d=>d.key===q.combo?.drink)?.label} · {available.dessert?.label}</p>}{p.notes&&<p>Note: {p.notes}</p>}
 <details className="ph-bag-details"><summary>Full ingredient selection</summary><ul>{p.slots.map(s=><li key={s.slot}>{topping(s.ingredient)?.label}: {s.portion}{s.side?" (on side)":""}</li>)}</ul></details>
 <div className="ph-custom-actions"><button onClick={()=>start(p.recipeKey,i)}>Edit</button><button onClick={()=>remove(i)}>Remove</button></div></article>})}</section>
    {(["sides","drinks"] as const).map(group=><section className="ph-custom-section" key={group}><h2>{group==="sides"?"Sides":"Drinks"}</h2>{group==="drinks"&&<ProductPhotoFrame photo={drinksPhoto} className="ph-drinks-food-photo" sizes="(max-width: 700px) 80vw, 36vw" label="Representative beverages · serving sizes below"/>}{(group==="sides"?SIDES:DRINKS).map(item=><div className="ph-extra-row" key={item.key}><div className="ph-extra-product">{extraProductPhotos[item.key]&&<ProductPhotoFrame photo={extraProductPhotos[item.key]} className="ph-extra-food-photo" sizes="72px"/>}<div><strong>{item.label}</strong><small>{item.size} · {item.priceCents?dollars(item.priceCents):"Free"}</small></div></div><div className="stepper"><button aria-label={"Remove "+item.label} disabled={!extras[group][item.key]} onClick={()=>changeExtra(group,item.key,-1)}>−</button><span aria-live="polite">{extras[group][item.key]??0}</span><button aria-label={"Add "+item.label} disabled={!!customer&&(group==="sides"?customer.stock.soldOutSides:customer.stock.soldOutDrinks).includes(item.key)} onClick={()=>changeExtra(group,item.key,1)}>+</button></div></div>)}</section>)}
   {!customer&&snapshot&&bagQuote&&<KitchenRehearsal key={JSON.stringify([catalog.version,bag,extras])} request={{dropId:catalog.version.split(":")[0],version:catalog.version,potatoes:bag,extras}} localSubtotal={bagQuote.subtotalCents}/>}</div><aside className="ph-builder-summary ph-bag-summary" aria-label="Bag total"><h2>Review bag</h2><dl><div><dt>Potatoes ({bag.length})</dt><dd>{bagQuote?dollars(bagQuote.subtotalCents-bagQuote.extrasCents):"—"}</dd></div><div><dt>Sides &amp; drinks</dt><dd>{bagQuote?dollars(bagQuote.extrasCents):"—"}</dd></div><div className="ph-builder-total"><dt>Subtotal before tax</dt><dd aria-live="polite">{bagQuote?dollars(bagQuote.subtotalCents):"—"}</dd></div></dl>{quoteError&&<p role="alert">{quoteError}</p>}{customer?<button className="cta" disabled={!bagQuote||!customer.stock.potatoAvailable||!customer.slots.some(s=>s.remaining>=bag.length)} onClick={()=>go("checkout")}>Checkout · {bagQuote?dollars(bagQuote.subtotalCents):"—"}</button>:<><button className="cta" disabled>Checkout not enabled</button><small>Customer checkout disabled. Owner rehearsals do not create orders or charges.</small></>}</aside></div>}
 </div>;
}

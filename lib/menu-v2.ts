// Owner-approved menu baseline: The Pothead Master Menu Configuration Specification V2, pp. 1–5.
// Catalog topping weights use eighths of an ounce; light portions can be half an eighth.
// This is a versioned development baseline, not a live drop or inventory record.
export const MENU_VERSION="2.0";
export const CATEGORY_ORDER=["Protein","Cheese/dairy","Specialty","Produce","Sauce"] as const;
export type Category=typeof CATEGORY_ORDER[number];
export type Topping={key:string;label:string;category:Category;addEighths:number;priceCents:number};
export const TOPPINGS:readonly Topping[]=[
 ["smoked_brisket","Smoked brisket","Protein",16,350],["taco_meat","Taco meat","Protein",16,250],["buffalo_chicken","Buffalo chicken","Protein",16,250],["sausage","Sausage","Protein",16,200],["scrambled_eggs","Scrambled eggs","Protein",16,150],["bacon","Bacon","Protein",8,150],
 ["cheddar","Cheddar cheese","Cheese/dairy",8,100],["cheese_blend","Cheese blend","Cheese/dairy",8,100],["sour_cream","Sour cream","Cheese/dairy",8,50],["butter","Regular butter","Cheese/dairy",4,50],["garlic_butter","Garlic butter","Cheese/dairy",4,50],
 ["mac_and_cheese","Mac and cheese","Specialty",24,200],["jalapeno_baked_beans","Jalapeño-baked beans","Specialty",16,150],["crispy_fried_onions","Crispy fried onions","Specialty",4,50],
 ["chives","Chives","Produce",2,50],["green_onions","Green onions","Produce",4,50],["sliced_jalapenos","Sliced jalapeños","Produce",4,50],["diced_onions","Diced onions","Produce",8,50],["tomato","Diced tomato","Produce",8,50],["lettuce","Lettuce","Produce",4,50],
 ["bbq_sauce","BBQ sauce","Sauce",12,50],["honey_bbq","Honey BBQ","Sauce",12,50],["buffalo_sauce","Buffalo sauce","Sauce",12,50],["hot_sauce","Hot sauce","Sauce",4,50],["ranch","Ranch","Sauce",12,50],["salsa","Salsa","Sauce",12,50],["gravy","Gravy","Sauce",16,50]
].map(([key,label,category,addEighths,priceCents])=>({key,label,category,addEighths,priceCents}) as Topping);
export type Recipe={key:string;label:string;priceCents:number;slots:Readonly<Record<string,number>>;experimentNumber?:number;description?:string};
export function experimentNumber(v:unknown):number|null{return typeof v==="number"&&Number.isSafeInteger(v)&&v>=1&&v<=9999?v:null;}
export function experimentLabel(n:number){return "Experiment #"+String(n).padStart(3,"0");}
export function defaultDropRecipes(entries:readonly {key:string;payload:Record<string,unknown>}[]){return Object.fromEntries(entries.filter(e=>e.payload.enabled===true&&!Object.hasOwn(e.payload,"experimentNumber")).map(e=>[e.key,null]));}
export const RECIPES:readonly Recipe[]=[
 {key:"classic",label:"The Classic",priceCents:999,slots:{butter:8,cheddar:20,sour_cream:16,chives:2,bacon:16}},
 {key:"pothead",label:"The Pothead",priceCents:1599,slots:{butter:8,smoked_brisket:44,jalapeno_baked_beans:32,bbq_sauce:16}},
 {key:"po_taco",label:"The Po-Taco",priceCents:1299,slots:{butter:8,cheese_blend:16,sour_cream:12,taco_meat:40,salsa:12,lettuce:8,tomato:12}},
 {key:"pot_of_gold",label:"The Pot of Gold",priceCents:1299,slots:{butter:8,cheese_blend:12,bacon:16,mac_and_cheese:48}},
 {key:"wake_and_bake",label:"Wake and Bake",priceCents:1399,slots:{butter:8,cheese_blend:12,bacon:16,scrambled_eggs:28,sausage:16,gravy:24}},
 {key:"hotbox",label:"The Hotbox",priceCents:1399,slots:{butter:8,cheddar:16,bacon:16,buffalo_chicken:40,ranch:16}},
 {key:"build_your_own",label:"Build Your Own",priceCents:799,slots:{butter:8}}
];
export const SIDES=[
 {key:"side_mac_and_cheese",label:"Mac and cheese",size:"8 oz",priceCents:349,ingredient:"mac_and_cheese",eighths:64},
 {key:"side_jalapeno_baked_beans",label:"Jalapeño-baked beans",size:"8 oz",priceCents:299,ingredient:"jalapeno_baked_beans",eighths:64},
 {key:"side_chips",label:"Chips",size:"Individual bag",priceCents:149,ingredient:null,eighths:0}
] as const;
export const DRINKS=[
 {key:"sweet_tea",label:"Homemade sweet tea",size:"24 fl oz",priceCents:249,combo:true},
 {key:"unsweet_tea",label:"Homemade unsweet tea",size:"24 fl oz",priceCents:249,combo:true},
 {key:"lemonade",label:"Homemade lemonade",size:"24 fl oz",priceCents:299,combo:true},
 {key:"dr_pepper",label:"Dr Pepper",size:"12 fl oz",priceCents:199,combo:true},
 {key:"diet_coke",label:"Diet Coke",size:"12 fl oz",priceCents:199,combo:true},
 {key:"coca_cola",label:"Coca-Cola",size:"12 fl oz",priceCents:199,combo:true},
 {key:"bottled_water",label:"Bottled water",size:"16.9 fl oz",priceCents:0,combo:false}
] as const;
export const COMBO_CENTS=599,CONTAINER_CENTS=50,PAID_LIMIT=5;
export type Side={key:string;label:string;size:string;priceCents:number;ingredient:string|null;eighths:number};
export type Drink={key:string;label:string;size:string;priceCents:number;combo:boolean};
export type MenuCatalog={recipes:readonly Recipe[];toppings:readonly Topping[];sides:readonly Side[];drinks:readonly Drink[];comboCents:number;containerCents:number;paidLimit:number;waterLimit:number|null;sideLimit:number|null;drinkLimit:number|null;version:string};
export const BASE_CATALOG:MenuCatalog={recipes:RECIPES,toppings:TOPPINGS,sides:SIDES,drinks:DRINKS,comboCents:COMBO_CENTS,containerCents:CONTAINER_CENTS,paidLimit:PAID_LIMIT,waterLimit:null,sideLimit:null,drinkLimit:null,version:MENU_VERSION};
export const topping=(key:string,c:MenuCatalog=BASE_CATALOG)=>c.toppings.find(t=>t.key===key);
export const recipe=(key:string,c:MenuCatalog=BASE_CATALOG)=>c.recipes.find(r=>r.key===key);
export const dollars=(cents:number)=>"$"+(cents/100).toFixed(2);
export type Portion="none"|"light"|"regular"|"extra";
export type Slot={slot:string;ingredient:string;portion:Portion;side:boolean};
export type AddOn={ingredient:string;side:boolean};
export type PotatoDraft={recipeKey:string;slots:Slot[];addons:AddOn[];comboDrink:string|null;notes:string};
export type Availability={menuKeys:readonly string[];ingredientKeys:readonly string[];drinkKeys:readonly string[];sideKeys:readonly string[];itemLimits?:Readonly<Record<string,number|null>>;dropCapacity?:number;dessert:{key:string;label:string;servings:number}|null};
// A fictional, non-transactional UI fixture. Real drops must use a server-authoritative snapshot.
export const DEMO_AVAILABILITY:Availability={menuKeys:RECIPES.map(r=>r.key),ingredientKeys:TOPPINGS.map(t=>t.key),drinkKeys:DRINKS.map(d=>d.key),sideKeys:SIDES.map(d=>d.key),dessert:{key:"fixture-dessert",label:"Weekly dessert (test selection)",servings:4}};
export function newPotato(key:string,c:MenuCatalog=BASE_CATALOG,a:Availability=DEMO_AVAILABILITY):PotatoDraft{
 const r=recipe(key,c);if(!r)throw Error("Unknown potato.");
 return {recipeKey:key,slots:Object.keys(r.slots).map(slot=>({slot,ingredient:slot==="butter"&&!a.ingredientKeys.includes("butter")?"garlic_butter":slot,portion:"regular",side:false})),addons:[],comboDrink:null,notes:""};
}
export function paidCount(d:PotatoDraft){return d.addons.length+d.slots.filter(s=>s.portion==="extra").length;}
export function replacementOptions(slot:string,c:MenuCatalog=BASE_CATALOG){const original=topping(slot,c);if(!original)return [];if(slot==="butter")return c.toppings.filter(t=>["butter","garlic_butter"].includes(t.key));return c.toppings.filter(t=>t.key===slot||(t.category===original.category&&t.category!=="Protein"));}
export type FinalIngredient={ingredient:string;eighths:number;side:boolean;chargeCents:number};
export function quotePotato(d:PotatoDraft,a:Availability,c:MenuCatalog=BASE_CATALOG){
 const r=recipe(d.recipeKey,c);if(!r||!a.menuKeys.includes(r.key))throw Error("Potato unavailable.");
 if(typeof d.notes!=="string"||d.notes.length>500||!Array.isArray(d.slots)||!Array.isArray(d.addons)||d.slots.length!==Object.keys(r.slots).length)throw Error("Invalid customization.");
 if(paidCount(d)>c.paidLimit)throw Error(c.paidLimit===5?"Maximum five paid additions.":`Maximum ${c.paidLimit} paid additions.`);
 const seenSlots=new Set<string>(),ingredients=new Set<string>(),lines:FinalIngredient[]=[];
 let toppingCents=0,containers=0;
 for(const s of d.slots){
  if(!Object.hasOwn(r.slots,s.slot)||seenSlots.has(s.slot)||!["none","light","regular","extra"].includes(s.portion)||typeof s.side!=="boolean")throw Error("Invalid recipe slot.");
  seenSlots.add(s.slot);
  const t=topping(s.ingredient,c);if(!t||!replacementOptions(s.slot,c).some(x=>x.key===s.ingredient))throw Error("Invalid substitution.");
  // Required preset ingredient cannot silently be omitted because of stockout.
  if(!a.ingredientKeys.includes(s.slot)&&!(s.slot==="butter"&&a.ingredientKeys.includes(s.ingredient)))throw Error("Required preset ingredient unavailable.");
  if(s.portion==="none"){if(s.side)throw Error("Removed portion cannot be packed.");continue;}
  if(ingredients.has(t.key)||!a.ingredientKeys.includes(t.key))throw Error("Duplicate or unavailable ingredient.");
  ingredients.add(t.key);
  // Provisional V2 swap-weight policy: original slot weight, then multiplier; owner sign-off required.
  const eighths=s.portion==="light"?r.slots[s.slot]/2:r.slots[s.slot]+(s.portion==="extra"?t.addEighths:0);
  const chargeCents=s.portion==="extra"?t.priceCents:0;toppingCents+=chargeCents;if(s.side)containers++;
  lines.push({ingredient:t.key,eighths,side:s.side,chargeCents});
 }
 for(const add of d.addons){
  const t=topping(add.ingredient,c);
  if(!t||typeof add.side!=="boolean"||ingredients.has(t.key)||!a.ingredientKeys.includes(t.key))throw Error("Duplicate or unavailable topping.");
  // Removed default slots must be edited through their slot; do not re-add as a conflicting line.
  if(d.slots.some(s=>s.ingredient===t.key))throw Error("Edit the existing recipe slot.");
  ingredients.add(t.key);toppingCents+=t.priceCents;if(add.side)containers++;
  lines.push({ingredient:t.key,eighths:t.addEighths,side:add.side,chargeCents:t.priceCents});
 }
 const drink=c.drinks.find(x=>x.key===d.comboDrink);
 if(d.comboDrink!==null&&(!drink?.combo||!a.drinkKeys.includes(drink.key)||!a.dessert||a.dessert.servings<1))throw Error("Combo requires an eligible drink and available dessert.");
 const comboCents=drink?c.comboCents:0;
 return {recipeKey:r.key,version:c.version,baseCents:r.priceCents,toppingCents,containers,containerCents:containers*c.containerCents,comboCents,subtotalCents:r.priceCents+toppingCents+containers*c.containerCents+comboCents,paidAdditions:paidCount(d),ingredients:lines,combo:drink&&a.dessert?{drink:drink.key,dessert:a.dessert.key}:null,notes:d.notes};
}

export type Extras={sides:Record<string,number>;drinks:Record<string,number>};
export const emptyExtras=():Extras=>({sides:{},drinks:{}});
export function quoteBag(potatoes:readonly PotatoDraft[],extras:Extras,a:Availability,c:MenuCatalog=BASE_CATALOG){
 if(!Array.isArray(potatoes)||!potatoes.length)throw Error("Add a potato before selecting extras.");
 // The existing supervised sandbox is limited to four potatoes, not a new commercial policy.
 if(potatoes.length>4)throw Error("Test bag limit: four potatoes.");
 const lines=potatoes.map(p=>quotePotato(p,a,c));
 const counts:Record<string,number>=Object.create(null);
 for(const p of potatoes){counts[p.recipeKey]=(counts[p.recipeKey]??0)+1;const limit=a.itemLimits?.[p.recipeKey];if(limit!=null&&counts[p.recipeKey]>limit)throw Error("Potato selection exceeds drop item limit.");}
 if(a.dropCapacity!=null&&potatoes.length>a.dropCapacity)throw Error("Drop capacity exceeded.");
 const comboCount=lines.filter(p=>p.combo).length;
 if(comboCount>(a.dessert?.servings??0))throw Error("Not enough dessert servings for these combos.");
 let extrasCents=0;
 const demand:Record<string,number>={},beverages:Record<string,number>={},sideServings:Record<string,number>={};
 const addDemand=(key:string,n:number)=>{demand[key]=(demand[key]??0)+n;};
 for(const line of lines){for(const i of line.ingredients)addDemand(i.ingredient,i.eighths);if(line.combo)beverages[line.combo.drink]=(beverages[line.combo.drink]??0)+1;}
 for(const [key,n] of Object.entries(extras.sides)){
  const side=c.sides.find(s=>s.key===key);
  if(!side||!Number.isSafeInteger(n)||n<0||!a.sideKeys.includes(key)||(n>0&&side.ingredient&&!a.ingredientKeys.includes(side.ingredient)))throw Error("Invalid or unavailable side.");
  if(!n)continue;extrasCents+=n*side.priceCents;sideServings[key]=n;if(side.ingredient)addDemand(side.ingredient,n*side.eighths);
 }
 for(const [key,n] of Object.entries(extras.drinks)){
  const drink=c.drinks.find(d=>d.key===key);
  if(!drink||!Number.isSafeInteger(n)||n<0||!a.drinkKeys.includes(key))throw Error("Invalid or unavailable drink.");
  if(!n)continue;extrasCents+=n*drink.priceCents;beverages[key]=(beverages[key]??0)+n;
 }
 if(c.sideLimit!==null&&Object.values(sideServings).reduce((sum,n)=>sum+n,0)>c.sideLimit)throw Error("Side limit exceeded.");
 if(c.drinkLimit!==null&&Object.values(beverages).reduce((sum,n)=>sum+n,0)>c.drinkLimit)throw Error("Drink limit exceeded.");
 if(c.waterLimit!==null&&(beverages.bottled_water??0)>c.waterLimit)throw Error("Free water limit exceeded.");
 const subtotalCents=lines.reduce((sum,p)=>sum+p.subtotalCents,extrasCents);
 if(!Number.isSafeInteger(subtotalCents)||Object.values(demand).some(n=>!Number.isSafeInteger(n*2))||Object.values(beverages).some(n=>!Number.isSafeInteger(n)))throw Error("Quantity exceeds supported range.");
 return {lines,extrasCents,subtotalCents,demand,beverages,sideServings,dessertServings:comboCount,jumboPotatoes:lines.length,containers:lines.reduce((sum,p)=>sum+p.containers,0)};
}

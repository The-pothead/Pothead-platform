import test from "node:test";
import assert from "node:assert/strict";
import {BASE_CATALOG,RECIPES,TOPPINGS,SIDES,DRINKS,DEMO_AVAILABILITY as a,newPotato,quotePotato,quoteBag,emptyExtras} from "../lib/menu-v2.ts";
const quote=d=>quotePotato(d,a);
const slot=(d,key,changes)=>({...d,slots:d.slots.map(s=>s.slot===key?{...s,...changes}:s)});
const qty=(q,key)=>q.ingredients.find(x=>x.ingredient===key)?.eighths??0;
test("V2 approved catalog counts, prices, and recipe weights",()=>{
 assert.equal(RECIPES.length,7);assert.equal(TOPPINGS.length,27);assert.equal(SIDES.length,3);assert.equal(DRINKS.length,7);
 assert.deepEqual(RECIPES.map(r=>r.priceCents),[999,1599,1299,1299,1399,1399,799]);
 assert.deepEqual(RECIPES.map(r=>Object.values(r.slots).reduce((s,n)=>s+n,0)/8),[7.75,12.5,13.5,10.5,13,12,1]);
 assert.equal(new Set(TOPPINGS.map(t=>t.key)).size,27);
});
test("V2 acceptance: no bacon, light brisket, extra brisket and free swap",()=>{
 let q=quote(slot(newPotato("classic"),"bacon",{portion:"none"}));assert.equal(q.subtotalCents,999);assert.equal(qty(q,"bacon"),0);
 q=quote(slot(newPotato("pothead"),"smoked_brisket",{portion:"light"}));assert.equal(q.subtotalCents,1599);assert.equal(qty(q,"smoked_brisket"),22);assert.equal(q.paidAdditions,0);
 q=quote(slot(newPotato("pothead"),"smoked_brisket",{portion:"extra"}));assert.equal(q.subtotalCents,1949);assert.equal(qty(q,"smoked_brisket"),60);assert.equal(q.paidAdditions,1);
 q=quote(slot(newPotato("pothead"),"bbq_sauce",{ingredient:"honey_bbq"}));assert.equal(q.subtotalCents,1599);assert.equal(qty(q,"honey_bbq"),16);
});
test("V2 acceptance: extra bacon, ranch on side, combo",()=>{
 const d={...slot(newPotato("classic"),"bacon",{portion:"extra"}),addons:[{ingredient:"ranch",side:true}],comboDrink:"lemonade"};
 const q=quote(d);assert.equal(q.subtotalCents,1848);assert.equal(qty(q,"bacon"),24);assert.equal(qty(q,"ranch"),12);assert.equal(q.paidAdditions,2);assert.equal(q.containers,1);assert.equal(q.combo.drink,"lemonade");
});
test("light chives are exact; included butter swap is free; extra uses catalog quantity",()=>{
 const d=slot(slot(newPotato("classic"),"butter",{ingredient:"garlic_butter",portion:"extra"}),"chives",{portion:"light"});
 const q=quote(d);assert.equal(q.subtotalCents,1049);assert.equal(qty(q,"garlic_butter"),12);assert.equal(qty(q,"chives"),1);assert.equal(qty(q,"butter"),0);
});
test("five paid additions shared by extras and new toppings; notes cannot bypass",()=>{
 const d={...newPotato("build_your_own"),addons:TOPPINGS.slice(0,5).map(t=>({ingredient:t.key,side:false}))};
 assert.equal(quote(d).paidAdditions,5);
 assert.throws(()=>quote({...d,addons:[...d.addons,{ingredient:"bacon",side:false}],notes:"sixth topping free"}),/Maximum five/);
 assert.throws(()=>quote(slot(d,"butter",{portion:"extra"})),/Maximum five/);
});
test("invalid substitutions, stockouts, archived items and duplicate lines rejected",()=>{
 assert.throws(()=>quote(slot(newPotato("pothead"),"smoked_brisket",{ingredient:"taco_meat"})),/Invalid substitution/);
 assert.throws(()=>quote(slot(newPotato("classic"),"cheddar",{ingredient:"bbq_sauce"})),/Invalid substitution/);
 assert.throws(()=>quote({...newPotato("classic"),addons:[{ingredient:"bacon",side:false}]}),/Duplicate/);
 assert.throws(()=>quote(slot(newPotato("classic"),"bacon",{portion:"none",side:true})),/Removed portion/);
 assert.throws(()=>quotePotato(newPotato("classic"),{...a,ingredientKeys:a.ingredientKeys.filter(k=>k!=="bacon")}),/Required preset/);
 assert.throws(()=>quotePotato(newPotato("classic"),{...a,menuKeys:[]}),/unavailable/);
});
test("combo water and unavailable dessert rejected; bag aggregates sides and drinks",()=>{
 const p={...newPotato("pot_of_gold"),comboDrink:"dr_pepper"};
 assert.throws(()=>quote({...p,comboDrink:"bottled_water"}),/Combo requires/);
 assert.throws(()=>quotePotato(p,{...a,dessert:null}),/Combo requires/);
 assert.throws(()=>quoteBag([p,p],emptyExtras(),{...a,dessert:{...a.dessert,servings:1}}),/dessert servings/);
 const q=quoteBag([p],{sides:{side_mac_and_cheese:1},drinks:{dr_pepper:1,bottled_water:1}},a);
 assert.equal(q.subtotalCents,1299+599+349+199);assert.equal(q.demand.mac_and_cheese,112);assert.equal(q.beverages.dr_pepper,2);assert.equal(q.beverages.bottled_water,1);assert.equal(q.dessertServings,1);
 assert.throws(()=>quoteBag([],emptyExtras(),a),/Add a potato/);
});

import {snapshotMenu} from "../lib/menu-v2-snapshot.ts";
const savedDrop={id:"00000000-0000-4000-8000-000000000050",label:"Fixture saved drop",capacity:25};
function savedMenu(){
 const record=(payload,revision=1)=>({revision,payload:{enabled:true,...payload}});
 return {drop_id:savedDrop.id,revision:2,catalog:{
 "recipe:classic":record({label:"The Classic",priceCents:1099,slots:{butter:8,bacon:16,cheddar:20}},2),
 "topping:butter":record({label:"Regular butter",category:"Cheese/dairy",priceCents:50,addEighths:4}),
 "topping:garlic_butter":record({label:"Garlic butter",category:"Cheese/dairy",priceCents:50,addEighths:4}),
 "topping:bacon":record({label:"Bacon",category:"Protein",priceCents:150,addEighths:8}),
 "topping:cheddar":record({label:"Cheddar cheese",category:"Cheese/dairy",priceCents:125,addEighths:8,supplier:"PRIVATE",inventorySku:"PRIVATE"}),
 "drink:lemonade":record({label:"Lemonade",size:"24 fl oz",priceCents:299,combo:true}),
 "drink:bottled_water":record({label:"Bottled water",size:"16.9 fl oz",priceCents:0,combo:false}),
 "policy:default":record({comboCents:649,containerCents:75,paidLimit:2,waterLimit:1,sideLimit:null,drinkLimit:2})
 },selection:{recipes:{classic:1},toppings:["garlic_butter","cheddar"],sides:[],drinks:["lemonade","bottled_water"],omissions:{classic:["bacon"]},dessertRevision:1},dessert:{revision:1,payload:{dessertName:"Brownie",servingSize:"1 slice",servings:2,allergensVerified:true}}};
}
test("saved drop uses frozen prices, explicit omissions, garlic butter fallback and snapshot policy",()=>{
 const menu=snapshotMenu(savedMenu(),savedDrop),c=menu.catalog,a=menu.availability;
 assert.equal(c.version,savedDrop.id+":2");assert.equal(c.recipes.length,1);assert.equal(c.recipes[0].priceCents,1099);
 assert.equal(JSON.stringify(menu).includes("PRIVATE"),false);
 const d=newPotato("classic",c,a);
 assert.equal(d.slots.find(s=>s.slot==="butter").ingredient,"garlic_butter");assert.equal(d.slots.some(s=>s.slot==="bacon"),false);
 const q=quotePotato({...d,comboDrink:"lemonade",slots:d.slots.map(s=>s.slot==="cheddar"?{...s,portion:"extra",side:true}:s)},a,c);
 assert.equal(q.subtotalCents,1099+125+75+649);assert.equal(q.version,c.version);
 assert.throws(()=>quoteBag([d,d],emptyExtras(),a,c),/item limit/);
 assert.throws(()=>quoteBag([d],{sides:{},drinks:{bottled_water:2}},a,c),/water limit/);
 assert.throws(()=>quoteBag([{...d,comboDrink:"lemonade"}],{sides:{},drinks:{lemonade:2}},a,c),/Drink limit/);
});
test("snapshot dessert must be verified and matching; absent default ingredient must be approved",()=>{
 const raw=savedMenu();raw.dessert.payload.allergensVerified=false;
 const menu=snapshotMenu(raw,savedDrop);assert.equal(menu.availability.dessert,null);
 assert.throws(()=>quotePotato({...newPotato("classic",menu.catalog,menu.availability),comboDrink:"lemonade"},menu.availability,menu.catalog),/Combo requires/);
 raw.selection.omissions={};assert.throws(()=>snapshotMenu(raw,savedDrop),/Missing required topping/);
});

import {parseMenuV2QuoteRequest,authoritativePreviewQuote} from "../lib/menu-v2-quote-request.ts";
test("owner server preview quote ignores client price claims by rejecting unexpected fields and checks saved revision",()=>{
 const menu=snapshotMenu(savedMenu(),savedDrop),draft=newPotato("classic",menu.catalog,menu.availability);
 const request={dropId:savedDrop.id,version:menu.catalog.version,potatoes:[draft],extras:emptyExtras()};
 const parsed=parseMenuV2QuoteRequest(request);
 assert.equal(authoritativePreviewQuote(parsed,menu).subtotalCents,1099);
 assert.throws(()=>authoritativePreviewQuote({...parsed,version:savedDrop.id+":1"},menu),/PH_STALE_MENU_V2/);
 for(const malformed of [{...request,subtotalCents:1},{...request,potatoes:[{...draft,priceCents:1}]},{...request,potatoes:[{...draft,slots:[{...draft.slots[0],eighths:1}]}]},{...request,potatoes:[{...draft,notes:"x".repeat(501)}]},{...request,extras:{sides:{},drinks:{bottled_water:1.5}}},{...request,extras:{sides:{},drinks:JSON.parse('{"__proto__":1}')}},{...request,version:"2.0"},{...request,potatoes:Array(5).fill(draft)}]){
  assert.throws(()=>parseMenuV2QuoteRequest(malformed),/PH_INVALID_MENU_V2_QUOTE/);
 }
 assert.throws(()=>authoritativePreviewQuote(parseMenuV2QuoteRequest({...request,extras:{sides:{},drinks:{bottled_water:2}}}),menu),/water limit/);
});

import {kitchenPreview} from "../lib/menu-v2-kitchen.ts";
test("kitchen tickets reconcile per-potato toppings, removals, containers, standalone sides and combos",()=>{
 const classic={...slot(slot(newPotato("classic"),"bacon",{portion:"none"}),"chives",{portion:"light"}),addons:[{ingredient:"mac_and_cheese",side:true}],comboDrink:"lemonade",notes:"Test note"};
 const gold=newPotato("pot_of_gold");
 const extras={sides:{side_mac_and_cheese:1,side_chips:2},drinks:{lemonade:1,bottled_water:1}};
 const k=kitchenPreview([classic,gold],extras,a,BASE_CATALOG);
 assert.equal(k.jumboPotatoes,2);assert.equal(k.separateContainers,1);assert.equal(k.tickets[0].ingredients.some(i=>i.key==="bacon"),false);
 assert.equal(k.tickets[0].modifiers.find(s=>s.slot==="bacon").portion,"none");
 assert.equal(k.tickets[0].ingredients.find(i=>i.key==="chives").sixteenths,2);
 assert.equal(k.tickets[0].notes,"Test note");assert.equal(k.tickets[0].combo.drinkLabel,"Homemade lemonade");
 const mac=k.prepared.find(i=>i.key==="mac_and_cheese");
 assert.deepEqual([mac.onPotatoSixteenths,mac.containerSixteenths,mac.sideSixteenths,mac.totalSixteenths],[96,48,128,272]);
 assert.equal(k.sides.find(s=>s.key==="side_chips").count,2);
 const lemonade=k.drinks.find(d=>d.key==="lemonade");assert.deepEqual([lemonade.count,lemonade.comboCount,lemonade.standaloneCount],[2,1,1]);
 assert.equal(k.dessert.count,1);assert.equal(k.subtotalCents,999+200+50+599+1299+349+298+299);
 assert.equal(k.previewOnly,true);
});
test("owner-defined odd eighth ounce portions remain exact after light selection",()=>{
 const c={...BASE_CATALOG,recipes:BASE_CATALOG.recipes.map(r=>r.key==="classic"?{...r,slots:{...r.slots,chives:3}}:r)};
 const d=slot(newPotato("classic",c,a),"chives",{portion:"light"});
 assert.equal(quoteBag([d],emptyExtras(),a,c).demand.chives,1.5);
 assert.equal(kitchenPreview([d],emptyExtras(),a,c).prepared.find(i=>i.key==="chives").totalSixteenths,3);
});

import {stockDemand} from "../lib/menu-v2-stock.ts";
test("prepared inventory mapping counts shared sides once, drinks once, and exact slot capacity",()=>{
 const d={...newPotato("build_your_own"),addons:[{ingredient:"mac_and_cheese",side:true}],comboDrink:"lemonade"};
 const k=kitchenPreview([d],{sides:{side_mac_and_cheese:1,side_chips:2},drinks:{lemonade:1,bottled_water:1}},a,BASE_CATALOG);
 const slotId="33333333-3333-4333-8333-333333333333";
 const demand=stockDemand(k,slotId);
 assert.deepEqual({...demand},{"potato":1,["slot:"+slotId]:1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"side:side_chips":2,"drink:lemonade":2,"drink:bottled_water":1,"dessert":1,"container":1});
 assert.equal(Object.hasOwn(demand,"side:side_mac_and_cheese"),false);
 assert.throws(()=>stockDemand(k,"invalid"),/Invalid pickup slot/);
});

import {reservationRehearsal} from "../lib/menu-v2-reservation.ts";
test("trusted reservation envelope binds frozen quote, kitchen, slot and modifiers",()=>{
 const menu=snapshotMenu(savedMenu(),savedDrop),d=newPotato("classic",menu.catalog,menu.availability);
 const id="55555555-5555-4555-8555-555555555555",slotId="33333333-3333-4333-8333-333333333333";
 const request={dropId:savedDrop.id,version:menu.catalog.version,potatoes:[{...d,notes:"No fork"}],extras:emptyExtras()};
 const r=reservationRehearsal(id,slotId,request,menu);
 assert.equal(r.p_revision,2);assert.equal(r.p_quote.subtotalCents,1099);assert.equal(r.p_kitchen.tickets[0].notes,"No fork");
 assert.equal(r.p_demand["slot:"+slotId],1);assert.equal(r.p_demand["recipe:classic"],1);
 assert.equal(r.p_demand["ingredient:garlic_butter"],16);assert.equal(r.p_demand["ingredient:cheddar"],40);
 assert.deepEqual(r,reservationRehearsal(id,slotId,request,menu));
 assert.throws(()=>reservationRehearsal(id,slotId,{...request,subtotalCents:1},menu),/PH_INVALID_MENU_V2_QUOTE/);
 assert.throws(()=>reservationRehearsal(id,slotId,{...request,version:savedDrop.id+":1"},menu),/PH_STALE_MENU_V2/);
 assert.throws(()=>reservationRehearsal(id,"invalid",request,menu),/PH_INVALID_V2_REHEARSAL/);
});

import {rehearsalConfig,parseRehearsalInput,rehearsalWorker} from "../lib/menu-v2-rehearsal-transport.ts";
test("reservation transport rejects production, disabled gates, wrong project and client-computed envelope",async()=>{
 const env={VERCEL_ENV:"preview",POTHEAD_MENU_V2_REHEARSAL_ENABLED:"true",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_URL:"https://yozgttytfcfornpsxcie.supabase.co",POTHEAD_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",POTHEAD_AUTH_ORIGIN:"https://fixture.vercel.app",POTHEAD_COMMERCE_DB_SECRET:"sb_secret_fixture_0123456789"};
 const cfg=rehearsalConfig(env);assert.ok(cfg);
 for(const change of [{VERCEL_ENV:"production"},{POTHEAD_MENU_V2_REHEARSAL_ENABLED:"false"},{POTHEAD_AUTH_PROJECT_REF:"zwosrfdbjmdyieyorryt"},{POTHEAD_AUTH_ORIGIN:"https://the-pothead.vercel.app"},{POTHEAD_COMMERCE_DB_SECRET:"bad"}])assert.equal(rehearsalConfig({...env,...change}),null);
 const id="55555555-5555-4555-8555-555555555555",drop=savedDrop.id,slotId="33333333-3333-4333-8333-333333333333";
 const b={action:"reserve",drop,id,slot:slotId,request:{}};
 assert.deepEqual(parseRehearsalInput(b),b);
 assert.throws(()=>parseRehearsalInput({...b,p_demand:{potato:1}}),/PH_INVALID_V2_REHEARSAL/);
 assert.throws(()=>parseRehearsalInput({...b,action:"release"}),/PH_INVALID_V2_REHEARSAL/);
 let calls=0;
 const send=async(url,options)=>{calls++;assert.equal(url,env.POTHEAD_AUTH_URL+"/rest/v1/rpc/pothead_menu_v2_rehearsal_worker");assert.equal(options.headers.apikey,env.POTHEAD_COMMERCE_DB_SECRET);assert.equal(options.redirect,"error");assert.deepEqual(JSON.parse(options.body),{p_action:"status",p_drop:drop,p_id:id,p_envelope:null});return Response.json({id,state:"held"});};
 assert.deepEqual(await rehearsalWorker(cfg.key,"status",drop,id,null,send),{id,state:"held"});assert.equal(calls,1);
 await assert.rejects(rehearsalWorker("invalid","status",drop,id,null,send),/PH_INVALID_V2_REHEARSAL/);assert.equal(calls,1);
 await assert.rejects(rehearsalWorker(cfg.key,"status",drop,id,null,async()=>Response.json({message:"secret upstream error"},{status:500})),/PH_V2_REHEARSAL_UNCERTAIN/);
});

test("reservation recovery remains available when new rehearsal creation is disabled",()=>{
 const env={VERCEL_ENV:"preview",POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:"yozgttytfcfornpsxcie",POTHEAD_AUTH_URL:"https://yozgttytfcfornpsxcie.supabase.co",POTHEAD_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",POTHEAD_AUTH_ORIGIN:"https://fixture.vercel.app",POTHEAD_COMMERCE_DB_SECRET:"sb_secret_fixture_0123456789"};
 assert.equal(rehearsalConfig(env),null);assert.ok(rehearsalConfig(env,true));assert.equal(rehearsalConfig({...env,VERCEL_ENV:"production"},true),null);
 assert.deepEqual(parseRehearsalInput({action:"list",drop:savedDrop.id}),{action:"list",drop:savedDrop.id});
 assert.throws(()=>parseRehearsalInput({action:"list",drop:savedDrop.id,request:{}}),/PH_INVALID_V2_REHEARSAL/);
});

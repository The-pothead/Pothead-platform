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

import {paymentCharges,checkoutAmounts} from "../lib/menu-v2-checkout-amounts.ts";
import {v2PaymentQuote,decideV2Payment} from "../lib/menu-v2-payment-contract.ts";
function amountFixture(){
 const d={...slot(newPotato("classic"),"bacon",{portion:"extra"}),addons:[{ingredient:"ranch",side:true}],comboDrink:"lemonade"};
 const extras={sides:{side_mac_and_cheese:1,side_chips:2},drinks:{lemonade:1,bottled_water:1}};
 const q=quoteBag([d],extras,a,BASE_CATALOG),k=kitchenPreview([d],extras,a,BASE_CATALOG);
 const taxable=Object.fromEntries(paymentCharges(q,k).map(c=>[c.kind+":"+c.key,c.kind!=="drink"||c.key!=="bottled_water"]));
 const policy={id:"fixture_only",revision:1,mode:"configured",rateBasisPoints:825,rounding:"order_half_up",taxable};
 return {q,k,policy};
}
test("checkout amount contract itemizes modifiers, combos, containers and extras without double charging",()=>{
 const {q,k,policy}=amountFixture(),result=checkoutAmounts(q,k,policy);
 assert.equal(result.subtotalCents,1848+349+298+299);
 assert.equal(result.taxCents,Math.floor((result.subtotalCents*825+5000)/10000));
 assert.equal(result.totalCents,result.subtotalCents+result.taxCents);
 assert.equal(result.lines.filter(c=>c.kind==="combo").length,1);
 assert.equal(result.lines.filter(c=>c.kind==="drink"&&c.key==="lemonade")[0].cents,299);
 assert.equal(result.lines.find(c=>c.key==="bottled_water").cents,0);
 assert.equal(result.lines.filter(c=>c.kind==="container")[0].cents,50);
 assert.equal(result.lines.filter(c=>c.kind==="topping").reduce((n,c)=>n+c.cents,0),200);
 assert.equal(result.lines.reduce((n,c)=>n+c.cents,0),result.subtotalCents);
 assert.throws(()=>checkoutAmounts(q,k,null),/PH_V2_TAX_POLICY_REQUIRED/);
 assert.throws(()=>checkoutAmounts(q,k,{...policy,taxable:{}}),/PH_V2_TAX_POLICY_REQUIRED/);
 assert.throws(()=>checkoutAmounts(q,k,{...policy,mode:"fictional_no_tax"}),/PH_V2_TAX_POLICY_REQUIRED/);
 const zero=checkoutAmounts(q,k,{...policy,mode:"fictional_no_tax",rateBasisPoints:0});
 assert.equal(zero.totalCents,result.subtotalCents);assert.equal(zero.taxCents,0);
 const line=checkoutAmounts(q,k,{...policy,rounding:"line_half_up"});
 assert.equal(line.taxCents,line.lines.filter(l=>l.taxable).reduce((n,l)=>n+Math.floor((l.cents*825+5000)/10000),0));
 assert.throws(()=>checkoutAmounts(q,{...k,subtotalCents:1},policy),/PH_INVALID_V2_PAYMENT_QUOTE/);
 const tampered=structuredClone(k);tampered.drinks.find(d=>d.key==="lemonade").standaloneCount=2;
 assert.throws(()=>checkoutAmounts(q,tampered,policy),/PH_INVALID_V2_PAYMENT_QUOTE/);
});
test("V2 payment evidence rejects wrong amounts, live sessions, legacy metadata and unsafe stock release",()=>{
 const {q,k,policy}=amountFixture(),amounts=checkoutAmounts(q,k,policy);
 const id="55555555-5555-4555-8555-555555555555",created=1800000000;
 const quote=v2PaymentQuote(id,amounts,created,created+2100);
 const record={quote,sessionId:"cs_test_Fixture",hold:"held",confirmedPaymentIntent:null};
 const s={id:record.sessionId,livemode:false,mode:"payment",status:"complete",payment_status:"paid",currency:"usd",amount_subtotal:amounts.subtotalCents,amount_total:amounts.totalCents,client_reference_id:id,metadata:{reservation_id:id,environment:"pothead-v2-test"},expires_at:quote.expiresAt,payment_intent:"pi_Fixture",total_details:{amount_tax:amounts.taxCents,amount_discount:0,amount_shipping:0}};
 assert.equal(decideV2Payment(record,s),"confirm_once");
 assert.equal(decideV2Payment({...record,hold:"converted",confirmedPaymentIntent:"pi_Fixture"},s),"already_confirmed");
 assert.equal(decideV2Payment({...record,hold:"released"},s),"manual_review");
 assert.equal(decideV2Payment(record,{...s,status:"expired",payment_status:"unpaid",payment_intent:null}),"release_once");
 assert.equal(decideV2Payment(record,{...s,status:"open",payment_status:"unpaid",payment_intent:null}),"wait");
 for(const bad of [{...s,livemode:true},{...s,amount_total:s.amount_total-1},{...s,metadata:{...s.metadata,environment:"pothead-test"}},{...s,total_details:{...s.total_details,amount_tax:0}},{...s,expires_at:s.expires_at+1}])assert.equal(decideV2Payment(record,bad),"manual_review");
 assert.throws(()=>v2PaymentQuote(id,{...amounts,totalCents:1},created,created+2100),/PH_INVALID_V2_PAYMENT_QUOTE/);
 assert.throws(()=>v2PaymentQuote(id,{...amounts,taxCents:amounts.taxCents+1,totalCents:amounts.totalCents+1},created,created+2100),/PH_INVALID_V2_PAYMENT_QUOTE/);
 assert.throws(()=>v2PaymentQuote(id,amounts,created,created+2099),/PH_INVALID_V2_PAYMENT_QUOTE/);
 amounts.lines[0].cents=1;assert.notEqual(quote.amounts.lines[0].cents,1);
});

import {v2SessionParameters,v2SandboxSession} from "../lib/menu-v2-stripe-test.ts";
test("V2 sandbox session adapter preserves payload and idempotency; checks exact provider evidence",async()=>{
 const {q,k,policy}=amountFixture(),amounts=checkoutAmounts(q,k,{...policy,mode:"fictional_no_tax",rateBasisPoints:0});
 const id="55555555-5555-4555-8555-555555555555",created=1800000000;
 const row={reservation_id:id,amounts,created_epoch:created,expires_epoch:created+2100,return_origin:"https://fixture.vercel.app",phase:"creating",session_id:null};
 const p=v2SessionParameters(row);assert.equal(p.get("metadata[environment]"),"pothead-v2-test");
 assert.equal([...p].filter(([key])=>key.endsWith("[unit_amount]")).reduce((n,[,v])=>n+Number(v),0),amounts.totalCents);
 assert.equal(p.toString(),v2SessionParameters(row).toString());
 assert.throws(()=>v2SessionParameters({...row,return_origin:"https://the-pothead.vercel.app"}),/PH_INVALID_V2_PAYMENT_QUOTE/);
 assert.throws(()=>v2SessionParameters({...row,amounts:checkoutAmounts(q,k,policy)}),/PH_INVALID_V2_PAYMENT_QUOTE/);
 const facts={object:"checkout.session",id:"cs_test_Fixture",livemode:false,mode:"payment",status:"open",payment_status:"unpaid",currency:"usd",amount_subtotal:amounts.subtotalCents,amount_total:amounts.totalCents,client_reference_id:id,metadata:{reservation_id:id,environment:"pothead-v2-test"},expires_at:row.expires_epoch,payment_intent:null,total_details:{amount_tax:0,amount_discount:0,amount_shipping:0},url:"https://checkout.stripe.com/c/pay/cs_test_Fixture"};
 let calls=0;
 const send=async(url,options)=>{calls++;assert.equal(url,"https://api.stripe.com/v1/checkout/sessions");assert.equal(options.method,"POST");assert.equal(options.headers["Idempotency-Key"],"pothead-v2-test-checkout:"+id);assert.equal(options.body.toString(),p.toString());return Response.json(facts);};
 assert.deepEqual(await v2SandboxSession("sk_test_Fixture",row,created,send),{sessionId:facts.id,url:facts.url});
 assert.deepEqual(await v2SandboxSession("sk_test_Fixture",row,created+20,send),{sessionId:facts.id,url:facts.url});
 await assert.rejects(v2SandboxSession("sk_test_Fixture",row,created+301,send),/PH_STRIPE_RECONCILIATION_REQUIRED/);
 await assert.rejects(v2SandboxSession("not-a-test-key",row,created,send),/PH_STRIPE_TEST_ONLY/);assert.equal(calls,2);
 const attached={...row,phase:"attached",session_id:facts.id};
 await v2SandboxSession("sk_test_Fixture",attached,created+400,async(url,o)=>{assert.equal(url,"https://api.stripe.com/v1/checkout/sessions/"+facts.id);assert.equal(o.method,"GET");assert.equal(o.body,undefined);return Response.json(facts);});
 for(const bad of [{...facts,amount_total:1},{...facts,livemode:true},{...facts,url:"https://example.invalid/"},{...facts,id:"cs_test_Other"}])await assert.rejects(v2SandboxSession("sk_test_Fixture",attached,created,async()=>Response.json(bad)),/PH_STRIPE_RECONCILIATION_REQUIRED/);
});

import {retrieveV2SandboxEvidence} from "../lib/menu-v2-stripe-test.ts";
test("V2 provider retrieval accepts only matching test session evidence and strips customer data",async()=>{
 const {q,k,policy}=amountFixture(),amounts=checkoutAmounts(q,k,{...policy,mode:"fictional_no_tax",rateBasisPoints:0});
 const id="55555555-5555-4555-8555-555555555555",created=1800000000;
 const row={reservation_id:id,amounts,created_epoch:created,expires_epoch:created+2100,return_origin:"https://fixture.vercel.app",phase:"creating",session_id:null};
 const facts={object:"checkout.session",id:"cs_test_Fixture",livemode:false,mode:"payment",status:"complete",payment_status:"paid",currency:"usd",amount_subtotal:amounts.subtotalCents,amount_total:amounts.totalCents,client_reference_id:id,metadata:{reservation_id:id,environment:"pothead-v2-test",unrelated:"ignored"},expires_at:row.expires_epoch,payment_intent:"pi_Fixture",total_details:{amount_tax:0,amount_discount:0,amount_shipping:0},customer_details:{email:"fixture@example.invalid"}};
 const evidence=await retrieveV2SandboxEvidence("sk_test_Fixture",row,facts.id,async(url,o)=>{assert.equal(url,"https://api.stripe.com/v1/checkout/sessions/"+facts.id);assert.equal(o.method,"GET");return Response.json(facts);});
 assert.equal(evidence.payment_intent,"pi_Fixture");assert.equal(Object.hasOwn(evidence,"customer_details"),false);assert.equal(Object.hasOwn(evidence.metadata,"unrelated"),false);
 for(const bad of [{...facts,amount_total:1},{...facts,livemode:true},{...facts,status:"expired",payment_status:"unpaid"},{...facts,id:"cs_test_other"}])await assert.rejects(retrieveV2SandboxEvidence("sk_test_Fixture",row,facts.id,async()=>Response.json(bad)),/PH_STRIPE_RECONCILIATION_REQUIRED/);
 const expired=await retrieveV2SandboxEvidence("sk_test_Fixture",row,facts.id,async()=>Response.json({...facts,status:"expired",payment_status:"unpaid",payment_intent:null}));
 assert.equal(expired.status,"expired");
 await assert.rejects(retrieveV2SandboxEvidence("sk_test_Fixture",{...row,phase:"attached",session_id:"cs_test_Other"},facts.id,async()=>{throw Error("unexpected call");}),/PH_STRIPE_RECONCILIATION_REQUIRED/);
});

import {paymentRehearsalConfig,parsePaymentAction,supervisePayment} from "../lib/menu-v2-payment-orchestration.ts";
test("supervised V2 payment workflow stages trusted totals before provider request and reuses attached session",async()=>{
 const {q,k}=amountFixture(),id="55555555-5555-4555-8555-555555555555",drop=savedDrop.id,origin="https://fixture.vercel.app",sessionId="cs_test_Fixture",url="https://checkout.stripe.com/c/pay/"+sessionId;
 const input=parsePaymentAction({action:"checkout",drop,id});
 let state="reserved",stored=null,calls=[];
 const worker=async(action,payload)=>{
  calls.push(action);
  if(action==="read")return {id,state,stored,quote:q,kitchen:k};
  if(action==="stage"){assert.equal(payload.amounts.totalCents,q.subtotalCents);assert.equal(payload.amounts.policy.mode,"fictional_no_tax");stored={reservation_id:id,amounts:payload.amounts,created_epoch:1800000000,expires_epoch:1800002100,return_origin:origin,phase:"unstarted",session_id:null};state="unstarted";}
  if(action==="begin"){if(state==="unstarted"){stored={...stored,phase:"creating"};state="creating";}return stored;}
  if(action==="attach"){assert.equal(payload.session,sessionId);stored={...stored,phase:"attached",session_id:sessionId};state="attached";}
  if(action==="reconcile"){assert.equal(payload.id,sessionId);state="paid";return {id,decision:"confirm_once"};}
  return stored;
 };
 const provider={open:async(row)=>{calls.push("provider");assert.ok(["creating","attached"].includes(row.phase));return {sessionId,url};},retrieve:async(row,s)=>{calls.push("retrieve");assert.equal(row.session_id,s);return {id:s};}};
 await assert.rejects(supervisePayment(input,origin,false,worker,provider),/PH_V2_PAYMENT_DISABLED/);
 assert.deepEqual(calls,["read"]);calls=[];
 assert.equal((await supervisePayment(input,origin,true,worker,provider)).url,url);
 assert.deepEqual(calls,["read","stage","read","begin","provider","attach","read"]);calls=[];
 assert.equal((await supervisePayment(input,origin,true,worker,provider)).url,url);
 assert.deepEqual(calls,["read","begin","provider","read"]);calls=[];
 const reconcile=parsePaymentAction({action:"reconcile",drop,id});
 assert.equal((await supervisePayment(reconcile,origin,false,worker,provider)).state,"paid");
 assert.deepEqual(calls,["read","retrieve","reconcile","read"]);calls=[];
 assert.equal((await supervisePayment(input,origin,true,worker,provider)).state,"paid");
 assert.deepEqual(calls,["read"]);
 assert.throws(()=>parsePaymentAction({action:"checkout",drop,id,subtotalCents:1}),/PH_INVALID_V2_PAYMENT_QUOTE/);
 assert.throws(()=>parsePaymentAction({action:"reconcile",drop,id,facts:{paid:true}}),/PH_INVALID_V2_PAYMENT_QUOTE/);
 assert.equal(paymentRehearsalConfig({VERCEL_ENV:"production"}),null);
});
test("uncertain V2 provider creation never triggers release or a replacement reservation",async()=>{
 const {q,k,policy}=amountFixture(),id="55555555-5555-4555-8555-555555555555",drop=savedDrop.id,origin="https://fixture.vercel.app";
 const stored={reservation_id:id,amounts:checkoutAmounts(q,k,{...policy,mode:"fictional_no_tax",rateBasisPoints:0}),created_epoch:1800000000,expires_epoch:1800002100,return_origin:origin,phase:"creating",session_id:null};
 const calls=[];const worker=async(action)=>{calls.push(action);return action==="read"?{id,state:"creating",stored,quote:q,kitchen:k}:stored;};
 const provider={open:async()=>{throw Error("provider timeout");},retrieve:async()=>{throw Error("unexpected call");}};
 await assert.rejects(supervisePayment(parsePaymentAction({action:"checkout",drop,id}),origin,true,worker,provider),/provider timeout/);
 assert.deepEqual(calls,["read","begin"]);calls.length=0;
 await assert.rejects(supervisePayment(parsePaymentAction({action:"reconcile",drop,id}),origin,false,worker,provider),/PH_STRIPE_RECONCILIATION_REQUIRED/);
 assert.deepEqual(calls,["read"]);
});

import {CHECKOUT_COOKIE,CHECKOUT_SESSION_SECONDS,issueCheckoutCapability,parseCheckoutCapability,checkoutSessionMatches,checkoutCookieAttributes,checkoutSameOrigin,parseCheckoutCommand} from "../lib/customer-checkout-session.ts";
test("customer checkout capability is opaque, unique, bound to stored digest and expires",()=>{
 const now=1800000000;
 const a=issueCheckoutCapability(now),b=issueCheckoutCapability(now);
 assert.notEqual(a.cookieValue,b.cookieValue);
 assert.notEqual(a.stored.id,b.stored.id);
 assert.match(a.stored.digest,/^[a-f0-9]{64}$/);
 const c=parseCheckoutCapability(a.cookieValue);
 assert.equal(c.id,a.stored.id);
 assert.equal(c.secret.length,43);
 assert.equal(JSON.stringify(a.stored).includes(c.secret),false);
 assert.equal(checkoutSessionMatches(a.cookieValue,a.stored,now),true);
 assert.equal(checkoutSessionMatches(a.cookieValue,a.stored,now+CHECKOUT_SESSION_SECONDS-1),true);
 assert.equal(checkoutSessionMatches(a.cookieValue,a.stored,now+CHECKOUT_SESSION_SECONDS),false);
 assert.equal(checkoutSessionMatches(a.cookieValue,a.stored,now-1),false);
 assert.equal(checkoutSessionMatches(b.cookieValue,a.stored,now),false);
 assert.equal(checkoutSessionMatches(a.stored.id+"."+parseCheckoutCapability(b.cookieValue).secret,a.stored,now),false);
 assert.equal(checkoutSessionMatches(a.cookieValue,{...a.stored,digest:"0".repeat(64)},now),false);
 assert.equal(checkoutSessionMatches(a.cookieValue,{...a.stored,expiresAt:a.stored.expiresAt+1},now),false);
 for(const value of [null,{},a.cookieValue+"=",a.stored.id, a.cookieValue+".extra","0".repeat(80)])assert.equal(parseCheckoutCapability(value),null);
 assert.throws(()=>issueCheckoutCapability(NaN),/PH_INVALID_CHECKOUT_SESSION/);
 assert.equal(CHECKOUT_COOKIE,"__Host-pothead-v2-checkout");
 assert.deepEqual(checkoutCookieAttributes(now,a.stored.expiresAt),{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:7200});
 assert.throws(()=>checkoutCookieAttributes(now,now),/PH_INVALID_CHECKOUT_SESSION/);
});
test("checkout mutations require exact configured HTTPS origin and POST",()=>{
 const origin="https://preview.example.com";
 const req=(method,header,url=origin+"/api/checkout")=>new Request(url,{method,headers:header===undefined?{}:{origin:header}});
 assert.equal(checkoutSameOrigin(req("POST",origin),origin),true);
 for(const r of [req("GET",origin),req("POST",undefined),req("POST","null"),req("POST","https://evil.example"),req("POST",origin,"https://evil.example/api")])assert.equal(checkoutSameOrigin(r,origin),false);
 assert.equal(checkoutSameOrigin(req("POST","http://preview.example.com","http://preview.example.com/api"),"http://preview.example.com"),false);
 assert.equal(checkoutSameOrigin(req("POST",origin),origin+"/"),false);
});
test("customer checkout accepts only request ID, slot ID and validated bag, never price or payment proof",()=>{
 const dropId="a0000000-0000-4000-8000-000000000001",requestId="a0000000-0000-4000-8000-000000000002",slotId="a0000000-0000-4000-8000-000000000003";
 const command={requestId,slotId,quote:{dropId,version:dropId+":1",potatoes:[newPotato("classic")],extras:emptyExtras()}};
 const parsed=parseCheckoutCommand(command);
 assert.equal(parsed.requestId,requestId);
 assert.equal(parsed.slotId,slotId);
 assert.equal(parsed.quote.potatoes[0].recipeKey,"classic");
 for(const extra of [{subtotalCents:1},{state:"paid"},{sessionDigest:"fake"},{paymentIntent:"pi_fake"}])assert.throws(()=>parseCheckoutCommand({...command,...extra}),/PH_INVALID_CHECKOUT_COMMAND/);
 assert.throws(()=>parseCheckoutCommand({...command,slotId:"invalid"}),/PH_INVALID_CHECKOUT_COMMAND/);
 assert.throws(()=>parseCheckoutCommand({...command,quote:{...command.quote,subtotalCents:1}}),/PH_INVALID_MENU_V2_QUOTE/);
 assert.throws(()=>parseCheckoutCommand({...command,quote:{...command.quote,potatoes:[]}}),/PH_INVALID_MENU_V2_QUOTE/);
});

import {CUSTOMER_TEST_ORIGIN,customerTestSessionParameters,openCustomerTestCheckout,retrieveCustomerTestEvidence} from "../lib/customer-stripe-test.ts";
import {customerPaymentConfig,parseCustomerPaymentAction,runCustomerPayment,settleCustomerPayment} from "../lib/customer-payment-orchestration.ts";
function customerTestFixture(){
 const {q,k}=amountFixture(),id="55555555-5555-4555-8555-555555555555",created=1800000000;
 const amounts=checkoutAmounts(q,k,{id:"customer_fictional_sandbox",revision:1,mode:"fictional_no_tax",rateBasisPoints:0,rounding:"order_half_up",taxable:Object.fromEntries(paymentCharges(q,k).map(c=>[c.kind+":"+c.key,false]))});
 const row={reservation_id:id,amounts,created_epoch:created,expires_epoch:created+2100,return_origin:CUSTOMER_TEST_ORIGIN,phase:"creating",session_id:null};
 const facts={object:"checkout.session",id:"cs_test_CustomerFixture",livemode:false,mode:"payment",status:"open",payment_status:"unpaid",currency:"usd",amount_subtotal:amounts.subtotalCents,amount_total:amounts.totalCents,client_reference_id:id,metadata:{reservation_id:id,environment:"pothead-v2-customer-test"},expires_at:row.expires_epoch,payment_intent:null,total_details:{amount_tax:0,amount_discount:0,amount_shipping:0},url:"https://checkout.stripe.com/c/pay/cs_test_CustomerFixture"};
 return {q,k,id,created,row,facts};
}
test("customer Stripe test adapter uses isolated identity, exact origin and stable idempotency",async()=>{
 const {row,facts,created,id}=customerTestFixture();
 const p=customerTestSessionParameters(row);
 assert.equal(p.get("metadata[environment]"),"pothead-v2-customer-test");
 assert.equal(p.get("success_url"),CUSTOMER_TEST_ORIGIN+"/checkout?testCheckout=returned");
 assert.throws(()=>customerTestSessionParameters({...row,return_origin:"https://the-pothead.vercel.app"}),/PH_INVALID_V2_PAYMENT_QUOTE/);
 const calls=[];const send=async(url,init)=>{calls.push({url,init});return Response.json(facts);};
 assert.equal((await openCustomerTestCheckout("sk_test_fixture",row,created,send)).sessionId,facts.id);
 assert.equal(calls[0].init.headers["Idempotency-Key"],"pothead-v2-customer-test-checkout:"+id);
 assert.equal(calls[0].init.method,"POST");
 await openCustomerTestCheckout("sk_test_fixture",{...row,phase:"attached",session_id:facts.id},created,send);
 assert.equal(calls[1].init.method,"GET");
 await assert.rejects(openCustomerTestCheckout("sk_live_fixture",row,created,send),/PH_STRIPE_TEST_ONLY/);
 await assert.rejects(openCustomerTestCheckout("sk_test_fixture",row,created,async()=>Response.json({...facts,metadata:{...facts.metadata,environment:"pothead-v2-test"}})),/PH_STRIPE_RECONCILIATION_REQUIRED/);
 const paid={...facts,status:"complete",payment_status:"paid",payment_intent:"pi_CustomerFixture",customer_details:{email:"fixture@example.invalid"}};
 const evidence=await retrieveCustomerTestEvidence("sk_test_fixture",row,facts.id,async()=>Response.json(paid));
 assert.equal(evidence.payment_intent,paid.payment_intent);
 assert.equal("customer_details" in evidence,false);
 await assert.rejects(retrieveCustomerTestEvidence("sk_test_fixture",row,facts.id,async()=>Response.json({...paid,amount_total:1})),/PH_STRIPE_RECONCILIATION_REQUIRED/);
});
test("customer payment stages and begins before provider creation, reconciles without browser proof",async()=>{
 const {q,k,id,row,facts}=customerTestFixture();let state="reserved",stored=null;const calls=[];
 const worker=async(action,payload)=>{calls.push(action);if(action==="read")return {id,state,stored,quote:q,kitchen:k};if(action==="stage"){assert.deepEqual(payload.amounts,row.amounts);state="unstarted";stored={...row,phase:"unstarted"};}if(action==="begin"&&state==="unstarted"){state="creating";stored={...row};}return stored;};
 const settlement=async(action,payload)=>{calls.push("settlement:"+action);if(action==="read")return {id,state,stored};if(action==="attach"){assert.equal(payload.session,facts.id);state="attached";stored={...row,phase:"attached",session_id:facts.id};return stored;}if(action==="reconcile"){assert.equal(payload.id,facts.id);state="paid";return {id,decision:"confirm_once"};}};
 const provider={open:async()=>{calls.push("provider");return {sessionId:facts.id,url:facts.url};},retrieve:async()=>{calls.push("retrieve");return {...facts,status:"complete",payment_status:"paid",payment_intent:"pi_CustomerFixture"};}};
 const input=parseCustomerPaymentAction({action:"checkout",id});
 await assert.rejects(runCustomerPayment(input,false,worker,settlement,provider),/PH_V2_CUSTOMER_PAYMENT_DISABLED/);
 assert.deepEqual(calls.splice(0),["read"]);
 assert.equal((await runCustomerPayment(input,true,worker,settlement,provider)).url,facts.url);
 assert.deepEqual(calls.splice(0),["read","stage","read","begin","provider","settlement:attach","read"]);
 assert.equal((await runCustomerPayment(input,true,worker,settlement,provider)).url,facts.url);
 assert.deepEqual(calls.splice(0),["read","begin","provider","read"]);
 assert.equal((await settleCustomerPayment(id,settlement,provider)).state,"paid");
 assert.deepEqual(calls.splice(0),["settlement:read","retrieve","settlement:reconcile","settlement:read"]);
 assert.equal((await settleCustomerPayment(id,settlement,provider)).state,"paid");
 assert.deepEqual(calls.splice(0),["settlement:read"]);
 assert.throws(()=>parseCustomerPaymentAction({action:"checkout",id,amount:1}),/PH_INVALID_CUSTOMER_PAYMENT/);
 assert.throws(()=>parseCustomerPaymentAction({action:"reconcile",id,session:facts.id}),/PH_INVALID_CUSTOMER_PAYMENT/);
 assert.equal(customerPaymentConfig({VERCEL_ENV:"production"}),null);
});
test("uncertain customer checkout never releases capacity or starts a replacement",async()=>{
 const {id,q,k,row}=customerTestFixture();const calls=[];
 const worker=async(action)=>{calls.push(action);return action==="read"?{id,state:"creating",stored:row,quote:q,kitchen:k}:row;};
 const settlement=async(action)=>{calls.push(action);return {id,state:"creating",stored:row};};
 const provider={open:async()=>{throw Error("provider timeout");},retrieve:async()=>{throw Error("unexpected retrieval");}};
 await assert.rejects(runCustomerPayment({action:"checkout",id},true,worker,settlement,provider),/provider timeout/);
 assert.deepEqual(calls.splice(0),["read","begin"]);
 await assert.rejects(settleCustomerPayment(id,settlement,provider),/PH_STRIPE_RECONCILIATION_REQUIRED/);
 assert.deepEqual(calls,["read"]);
});

import {createHmac as customerWebhookHmac} from "node:crypto";
import {acceptCustomerWebhook,customerRecoveryBatch,customerRecoveryConfig,customerRecoveryExtraClaimAllowed,customerRecoveryTickBudget} from "../lib/customer-payment-recovery.ts";
test("customer webhook acknowledges only signed and durably stored customer test events",async()=>{
 const {id,facts}=customerTestFixture(),now=1800000000,secret="whsec_fixture",events=[];
 const event={object:"event",id:"evt_customerfixture",livemode:false,type:"checkout.session.completed",data:{object:facts}};
 const raw=new TextEncoder().encode(JSON.stringify(event));
 const signature="t="+now+",v1="+customerWebhookHmac("sha256",secret).update(now+".").update(raw).digest("hex");
 const store={enqueue:async e=>{events.push(e);}};
 assert.equal(await acceptCustomerWebhook(secret,raw,signature,now,store),200);
 assert.deepEqual(events,[{id:event.id,holdId:id,sessionId:facts.id}]);
 assert.equal(await acceptCustomerWebhook(secret,raw,signature,now+301,store),400);
 assert.equal(await acceptCustomerWebhook(secret,raw,null,now,store),400);
 assert.equal(await acceptCustomerWebhook(secret,raw,signature,now,{enqueue:async()=>{throw Error("database unavailable");}}),503);
 const legacy=new TextEncoder().encode(JSON.stringify({...event,data:{object:{...facts,metadata:{...facts.metadata,environment:"pothead-test"}}}}));
 const legacySig="t="+now+",v1="+customerWebhookHmac("sha256",secret).update(now+".").update(legacy).digest("hex");
 assert.equal(await acceptCustomerWebhook(secret,legacy,legacySig,now,store),200);
 assert.equal(events.length,1);
 assert.equal(customerRecoveryConfig({VERCEL_ENV:"production"}),null);
});
test("customer recovery retrieves fresh provider evidence and retries failures without releasing attempted stock",async()=>{
 const {id,row,facts}=customerTestFixture(),calls=[];
 const job={id:"evt_customerfixture",reservationId:id,sessionId:facts.id,kind:"webhook",lease:"fixture",attempt:1};
 const store={schedule:async()=>{calls.push("schedule");return 1;},claim:async()=>job,finish:async(j,observed)=>{calls.push("finish");assert.equal(j,job);assert.equal(observed.id,facts.id);return {state:"done",code:"confirm_once"};},fail:async()=>{calls.push("fail");}};
 const read=async reservation=>{calls.push("read");return {id:reservation,stored:row};};
 const provider={retrieve:async()=>{calls.push("retrieve");return {...facts,status:"complete",payment_status:"paid",payment_intent:"pi_fixture"};}};
 assert.deepEqual(await customerRecoveryBatch(store,read,provider),{scheduled:1,completed:1,reviews:0,failed:0});
 assert.deepEqual(calls.splice(0),["schedule","read","retrieve","finish"]);
 const failed=await customerRecoveryBatch(store,read,{retrieve:async()=>{throw Error("provider unavailable");}});
 assert.equal(failed.failed,1);
 assert.deepEqual(calls,["schedule","read","fail"]);
});

import {customerCheckoutConfig,parseCustomerCheckoutInput,checkedCustomerMenu,customerMenuProjection,runCustomerCheckout} from "../lib/customer-checkout-transport.ts";
import {checkoutProof} from "../lib/customer-checkout-session.ts";
function customerMenuFixture(){
 const slotId="a0000000-0000-4000-8000-000000000003";
 return {drop:savedDrop,saved:savedMenu(),remaining:{potato:4,container:2,"recipe:classic":1,"ingredient:garlic_butter":32,"ingredient:cheddar":80,"drink:lemonade":0,"drink:bottled_water":4,dessert:2,["slot:"+slotId]:3},slots:[{id:slotId,startsAt:"2026-12-09T12:00:00Z",endsAt:"2026-12-09T12:20:00Z",remaining:3}],salesCloseAt:"2026-12-09T11:00:00Z"};
}
test("customer published-menu response is sanitized and inventory hints do not expose the private budget",()=>{
 const fixture=customerMenuFixture(),p=customerMenuProjection(checkedCustomerMenu(fixture,savedDrop.id));
 assert.equal(p.menu.catalog.recipes[0].priceCents,1099);
 assert.equal(p.slots[0].remaining,3);
 assert.deepEqual(p.stock.soldOutDrinks,["lemonade"]);
 assert.equal(p.stock.potatoAvailable,true);
 assert.equal("remaining" in p,false);
 assert.equal("saved" in p,false);
 assert.equal(JSON.stringify(p).includes("PRIVATE"),false);
 assert.throws(()=>checkedCustomerMenu(null,savedDrop.id),/PH_DROP_CLOSED/);
 assert.throws(()=>checkedCustomerMenu({...fixture,remaining:{potato:-1}},savedDrop.id),/PH_CUSTOMER_CHECKOUT_UNAVAILABLE/);
 assert.throws(()=>parseCustomerCheckoutInput({action:"menu",dropId:savedDrop.id,proof:"fake"}),/PH_INVALID_CHECKOUT_COMMAND/);
 assert.equal(customerCheckoutConfig({VERCEL_ENV:"production"}),null);
});
test("customer checkout issues opaque cookie and reserves with authoritative pricing; retry survives gate shutdown",async()=>{
 const now=1800000000,fixture=customerMenuFixture(),menu=snapshotMenu(fixture.saved,fixture.drop),calls=[];
 const requestId="a0000000-0000-4000-8000-000000000004",slotId=fixture.slots[0].id;
 const command={requestId,slotId,quote:{dropId:savedDrop.id,version:menu.catalog.version,potatoes:[newPotato("classic",menu.catalog,menu.availability)],extras:emptyExtras()}};
 let saved=null,reservation=null;
 const worker=async(action,proof,payload)=>{
  calls.push(action);
  if(action==="issue"){saved={id:proof.id,digest:proof.digest,issuedAt:payload.issuedAt,expiresAt:payload.issuedAt+7200};return saved;}
  if(action==="session")return proof.id===saved?.id&&proof.digest===saved?.digest?saved:null;
  if(action==="menu"){assert.equal(proof,null);return fixture;}
  if(action==="recover")return reservation;
  if(action==="reserve"){
   assert.equal(payload.p_quote.subtotalCents,1099);
   assert.equal(payload.p_demand.potato,1);
   assert.equal(payload.p_demand["slot:"+slotId],1);
   reservation={id:requestId,slotId,state:"held",subtotalCents:1099,revision:2};return reservation;
  }
  if(action==="current")return {...reservation,dropId:savedDrop.id};
 };
 const start=await runCustomerCheckout({action:"start"},undefined,now,true,worker);
 assert.equal(start.result.expiresAt,now+7200);
 assert.equal(checkoutProof(start.cookie.value).digest,saved.digest);
 assert.equal(JSON.stringify(start.result).includes(saved.digest),false);
 assert.deepEqual(calls.splice(0),["issue"]);
 const input=parseCustomerCheckoutInput({action:"reserve",command});
 const result=await runCustomerCheckout(input,start.cookie.value,now,true,worker);
 assert.equal(result.result.subtotalCents,1099);
 assert.equal(result.result.dropId,savedDrop.id);
 assert.deepEqual(calls.splice(0),["session","recover","menu","reserve"]);
 assert.deepEqual(await runCustomerCheckout(input,start.cookie.value,now,false,worker),result);
 assert.deepEqual(calls.splice(0),["session","recover"]);
 const denied=async()=>{throw Error("PH_CHECKOUT_RATE_LIMIT");};
 assert.deepEqual(await runCustomerCheckout(input,start.cookie.value,now,true,worker,denied),result);
 assert.deepEqual(calls.splice(0),["session","recover"]);
 const fresh=parseCustomerCheckoutInput({action:"reserve",command:{...command,requestId:"a0000000-0000-4000-8000-000000000005"}});
 const prior=reservation;reservation=null;
 await assert.rejects(runCustomerCheckout(fresh,start.cookie.value,now,true,worker,denied),/PH_CHECKOUT_RATE_LIMIT/);
 assert.deepEqual(calls.splice(0),["session","recover"]);
 reservation=prior;
 assert.equal((await runCustomerCheckout({action:"current"},start.cookie.value,now,false,worker)).result.id,requestId);
 assert.deepEqual(calls.splice(0),["session","current"]);
 await assert.rejects(runCustomerCheckout(input,issueCheckoutCapability(now).cookieValue,now,true,worker),/PH_CHECKOUT_SESSION_REQUIRED/);
 await assert.rejects(runCustomerCheckout({action:"start"},undefined,now,false,worker),/PH_V2_CUSTOMER_DISABLED/);
});

import {normalizePickupDetails,parsePickupAction,runPickupAction} from "../lib/customer-pickup-details.ts";
test("pickup details normalize contact and vehicle information without accepting arbitrary fields",()=>{
 const raw={name:" Test Customer ",phone:"(202) 555-0123",color:" White ",make:"Ford",model:"F-150"};
 const normalized={name:"Test Customer",phone:"+12025550123",color:"White",make:"Ford",model:"F-150"};
 assert.deepEqual(normalizePickupDetails(raw),normalized);
 assert.deepEqual(normalizePickupDetails(normalized),normalized);
 for(const changed of [{phone:"123"},{phone:"letters"},{name:" "},{model:"x".repeat(51)},{color:"white\nblue"},{licensePlate:"extra"}])assert.throws(()=>normalizePickupDetails({...raw,...changed}),/PH_INVALID_PICKUP_DETAILS/);
 const id="a0000000-0000-4000-8000-000000000004";
 assert.deepEqual(parsePickupAction({action:"save",id,details:raw}),{action:"save",id,details:normalized});
 assert.throws(()=>parsePickupAction({action:"read",id,session:"other"}),/PH_INVALID_PICKUP_DETAILS/);
});
test("pickup transport derives proof from cookie and rejects invalid ownership without exposing secrets",async()=>{
 const id="a0000000-0000-4000-8000-000000000004",cap=issueCheckoutCapability(1800000000),input=parsePickupAction({action:"save",id,details:{name:"Test Customer",phone:"2025550123",color:"White",make:"Ford",model:"F-150"}});
 const send=async(url,init)=>{const b=JSON.parse(init.body);assert.equal(b.p_session,cap.stored.id);assert.equal(b.p_digest,cap.stored.digest);assert.equal(b.p_id,id);assert.equal(b.p_payload.phone,"+12025550123");return Response.json(b.p_payload);};
 assert.deepEqual(await runPickupAction("sb_secret_fixture_0123456789",cap.cookieValue,input,send),input.details);
 await assert.rejects(runPickupAction("sb_secret_fixture_0123456789","invalid",input,send),/PH_CHECKOUT_SESSION_REQUIRED/);
});

import {readOwnedReservation,readCustomerPayment,checkoutMessage,pickupTime} from "../lib/customer-checkout-ui.ts";
test("customer UI accepts only owned reservation and test payment status, not arbitrary redirects",()=>{
 const id="a0000000-0000-4000-8000-000000000004",dropId=savedDrop.id,slotId="a0000000-0000-4000-8000-000000000003";
 const r={id,dropId,slotId,state:"held",subtotalCents:1099,revision:2};
 assert.deepEqual(readOwnedReservation(r),r);
 assert.equal(readOwnedReservation(null),null);
 assert.throws(()=>readOwnedReservation({...r,subtotalCents:-1}),/PH_CUSTOMER_CHECKOUT_UNAVAILABLE/);
 const payment={id,state:"attached",subtotalCents:1099,expiresAt:1800002100,url:"https://checkout.stripe.com/c/pay/cs_test_CustomerFixture#example"};
 assert.deepEqual(readCustomerPayment(payment,id),payment);
 const gPayment={...payment,url:"https://checkout.stripe.com/g/pay/cs_test_CustomerFixture#example"};
 assert.deepEqual(readCustomerPayment(gPayment,id),gPayment);
 for(const url of ["https://checkout.stripe.com/g/pay/cs_live_Fixture","https://evil.example/g/pay/cs_test_Fixture","https://checkout.stripe.com/g/pay/cs_test_Fixture/extra","https://checkout.stripe.com/x/pay/cs_test_Fixture","https://user@checkout.stripe.com/g/pay/cs_test_Fixture"])assert.throws(()=>readCustomerPayment({...payment,url},id),/PH_CUSTOMER_PAYMENT_UNCERTAIN/);
 for(const url of ["https://evil.example/c/pay/cs_test_CustomerFixture","https://checkout.stripe.com/c/pay/cs_live_Fixture","https://checkout.stripe.com@evil.example/c/pay/cs_test_Fixture"])assert.throws(()=>readCustomerPayment({...payment,url},id),/PH_CUSTOMER_PAYMENT_UNCERTAIN/);
 assert.throws(()=>readCustomerPayment({...payment,state:"paid"},id),/PH_CUSTOMER_PAYMENT_UNCERTAIN/);
 assert.equal(readCustomerPayment({...payment,url:undefined,state:"paid"},id).state,"paid");
 assert.match(checkoutMessage("PH_CUSTOMER_PAYMENT_UNCERTAIN"),/Do not start another order/);
 assert.match(pickupTime("2026-12-09T12:00:00Z"),/6:00 AM CST/);
});

import {readCustomerTracking} from "../lib/customer-checkout-ui.ts";
test("customer tracking verifies ownership identifiers, monotonic state vocabulary and receipt arithmetic",()=>{
 const id="a0000000-0000-4000-8000-000000000004",dropId=savedDrop.id;
 const r={id,dropId,state:"ready",pickupAt:"2026-12-09T12:00:00Z",pickupEndsAt:"2026-12-09T12:20:00Z",confirmedAt:"2026-12-08T12:00:00Z",updatedAt:"2026-12-09T11:55:00Z",subtotalCents:1099,taxCents:0,totalCents:1099,lines:[{id:"p1:base",label:"Classic",cents:1099}],previewOnly:true};
 assert.deepEqual(readCustomerTracking(r,id,dropId),r);
 for(const change of [{id:dropId},{state:"refunded"},{totalCents:1},{lines:[]},{pickupEndsAt:r.pickupAt},{updatedAt:"2026-12-07T00:00:00Z"},{previewOnly:false}])assert.throws(()=>readCustomerTracking({...r,...change},id,dropId),/PH_CUSTOMER_CHECKOUT_UNAVAILABLE/);
 const sanitized=readCustomerTracking({...r,phone:"fixture",lines:[{...r.lines[0],privateField:"fixture"}]},id,dropId);
 assert.deepEqual(sanitized,r);
});

import {customerTestRefund,runCustomerRefundBatch,customerRefundConfig} from "../lib/customer-refund-worker.ts";
function customerRefundFixture(){
 const j={reservationId:"55555555-5555-4555-8555-555555555555",requestId:"66666666-6666-4666-8666-666666666666",lease:"77777777-7777-4777-8777-777777777777",paymentIntent:"pi_customerfixture",amountCents:1348,currency:"usd",state:"creating",refundId:null,firstSubmitEpoch:1800000000};
 const facts={id:"re_customerfixture",object:"refund",amount:1348,currency:"usd",payment_intent:j.paymentIntent,metadata:{refund_request_id:j.requestId,reservation_id:j.reservationId,environment:"pothead-v2-customer-test"},status:"succeeded"};
 return {j,facts};
}
test("customer refund provider uses immutable full amount and distinct stable idempotency key",async()=>{
 const {j,facts}=customerRefundFixture(),calls=[];
 const send=async(url,init)=>{calls.push({url,init});return Response.json(facts);};
 assert.deepEqual(await customerTestRefund("sk_test_fixture",j,j.firstSubmitEpoch,send),facts);
 assert.equal(calls[0].init.headers["Idempotency-Key"],"pothead-v2-customer-test-refund:"+j.requestId);
 assert.equal(calls[0].init.body.get("amount"),"1348");
 assert.equal(calls[0].init.body.get("metadata[reservation_id]"),j.reservationId);
 await customerTestRefund("sk_test_fixture",j,j.firstSubmitEpoch+300,send);
 assert.equal(calls[0].init.headers["Idempotency-Key"],calls[1].init.headers["Idempotency-Key"]);
 assert.equal(calls[0].init.body.toString(),calls[1].init.body.toString());
 await assert.rejects(customerTestRefund("sk_test_fixture",j,j.firstSubmitEpoch+72000,send),/PH_CUSTOMER_REFUND_REVIEW/);
 await assert.rejects(customerTestRefund("sk_live_fixture",j,j.firstSubmitEpoch,send),/PH_STRIPE_TEST_ONLY/);
 await assert.rejects(customerTestRefund("sk_test_fixture",j,j.firstSubmitEpoch,async()=>Response.json({...facts,amount:1})),/PH_CUSTOMER_REFUND_REVIEW/);
 await customerTestRefund("sk_test_fixture",{...j,state:"attached",refundId:facts.id},j.firstSubmitEpoch+80000,send);
 assert.equal(calls[2].init.method,"GET");
 assert.equal(customerRefundConfig({VERCEL_ENV:"production"}),null);
});
test("customer refund worker verifies sandbox, rechecks lease and leaves ambiguous result retryable",async()=>{
 const {j,facts}=customerRefundFixture(),calls=[];
 const store={claim:async allow=>{calls.push("claim");assert.equal(allow,true);return j;},authorize:async()=>{calls.push("authorize");return true;},finish:async(_,f)=>{calls.push("finish");assert.deepEqual(f,facts);return {state:"succeeded"};},fail:async()=>{calls.push("fail");}};
 const send=async(url)=>{if(url.endsWith("/account")){calls.push("account");return Response.json({object:"account",id:"acct_1UjDXh6fw1yRX0kQ"});}calls.push("provider");return Response.json(facts);};
 assert.deepEqual(await runCustomerRefundBatch("sk_test_fixture",true,store,send,()=>j.firstSubmitEpoch),{processed:1,result:{state:"succeeded"}});
 assert.deepEqual(calls.splice(0),["account","claim","authorize","provider","finish"]);
 await runCustomerRefundBatch("sk_test_fixture",true,{...store,authorize:async()=>false},send,()=>j.firstSubmitEpoch);
 assert.deepEqual(calls.splice(0),["account","claim","fail"]);
 await runCustomerRefundBatch("sk_test_fixture",true,{...store,finish:async()=>{throw Error("lost response");}},send,()=>j.firstSubmitEpoch);
 assert.deepEqual(calls,["account","claim","authorize","provider","fail"]);
});

import {deriveReceiptCapability,receiptProof,receiptCookieAttributes,receiptAccess} from "../lib/customer-receipt-access.ts";
test("receipt capability is deterministic for original checkout and cannot authorize checkout",()=>{
 const now=1800000000,session=issueCheckoutCapability(now),id="55555555-5555-4555-8555-555555555555";
 const a=deriveReceiptCapability(session.cookieValue,id);
 assert.deepEqual(deriveReceiptCapability(session.cookieValue,id),a);
 assert.notEqual(deriveReceiptCapability(issueCheckoutCapability(now).cookieValue,id).value,a.value);
 assert.equal(a.value.length,101);
 assert.equal(checkoutProof(a.value),null);
 assert.equal(receiptProof(session.cookieValue),null);
 assert.notEqual(a.proof.digest,a.checkout.digest);
 assert.equal(receiptProof(a.value+"x"),null);
 assert.deepEqual(receiptCookieAttributes(now,now+2592000),{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:2592000});
 assert.throws(()=>receiptCookieAttributes(now,now),/PH_RECEIPT_ACCESS_REQUIRED/);
});
test("receipt transport uses separate read-only proof and omits checkout proof on recovery",async()=>{
 const now=1800000000,id="55555555-5555-4555-8555-555555555555",dropId=savedDrop.id,session=issueCheckoutCapability(now),cap=deriveReceiptCapability(session.cookieValue,id);
 const receipt={id,dropId,state:"ready",pickupAt:"2026-12-09T12:00:00Z",pickupEndsAt:"2026-12-09T12:20:00Z",confirmedAt:"2026-12-08T12:00:00Z",updatedAt:"2026-12-09T11:55:00Z",subtotalCents:1099,taxCents:0,totalCents:1099,lines:[{id:"p1:base",label:"Classic",cents:1099}],previewOnly:true};
 const calls=[];const send=async(_,init)=>{calls.push(JSON.parse(init.body));return Response.json({receipt,expiresAt:now+2592000});};
 assert.deepEqual(await receiptAccess("sb_secret_fixture_0123456789",cap.value,session.cookieValue,send),{receipt,expiresAt:now+2592000});
 assert.equal(calls[0].p_action,"issue");assert.equal(calls[0].p_checkout_digest,session.stored.digest);
 await receiptAccess("sb_secret_fixture_0123456789",cap.value,undefined,send);
 assert.deepEqual(calls[1],{p_action:"read",p_id:id,p_digest:cap.proof.digest,p_session:null,p_checkout_digest:null});
 await assert.rejects(receiptAccess("sb_secret_fixture_0123456789",session.cookieValue,undefined,send),/PH_RECEIPT_ACCESS_REQUIRED/);
});

import {customerEdge,customerEdgeConfig} from "../lib/customer-edge-commerce.ts";
import {createHmac as edgeFixtureHmac} from "node:crypto";
test("dedicated customer edge denies wrong project, credentials and disabled work; signed unrelated events ignored",async()=>{
 const now=1800000000,origin="https://yozgttytfcfornpsxcie.supabase.co",url=origin+"/functions/v1/pothead-customer-sandbox",env={SUPABASE_URL:origin,SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture_0123456789"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:"a".repeat(64)};
 assert.equal(customerEdgeConfig({...env,SUPABASE_URL:"https://zwosrfdbjmdyieyorryt.supabase.co"}),null);
 assert.equal(customerEdgeConfig({...env,POTHEAD_STRIPE_SECRET_KEY:"sk_live_fixture"}),null);
 assert.equal(customerEdgeConfig(env).enabled,false);
 const calls=[];
 const send=async(u,init)=>{calls.push({u,body:init.body});if(u.endsWith("/account"))return Response.json({object:"account",id:"acct_1UjDXh6fw1yRX0kQ"});if(u.endsWith("/pothead_commerce_worker"))return Response.json({code:"P0001",message:"PH_INVALID_WORKER_REQUEST"},{status:400});return Response.json("queued");};
 const req=(headers,body)=>new Request(url,{method:"POST",headers,body:JSON.stringify(body)});
 const auth={Authorization:"Bearer "+"a".repeat(64)};
 assert.equal((await customerEdge(req({}, {action:"tick"}),env,send,()=>now)).status,401);
 assert.equal(calls.length,0);
 const probe=await customerEdge(req(auth,{action:"probe"}),env,send,()=>now);
 assert.equal(probe.status,200);
 assert.deepEqual(await probe.json(),{ok:true,stripeVerified:true,databaseVerified:true,edgeEnabled:false,refundSubmissionEnabled:false});
 calls.length=0;
 assert.equal((await customerEdge(req(auth,{action:"tick"}),env,send,()=>now)).status,503);
 assert.equal(calls.length,1);
 const evt={object:"event",id:"evt_customerfixture",livemode:false,type:"checkout.session.completed",data:{object:{object:"checkout.session",livemode:false,id:"cs_test_customerfixture",client_reference_id:"55555555-5555-4555-8555-555555555555",metadata:{environment:"pothead-v2-customer-test",reservation_id:"55555555-5555-4555-8555-555555555555"}}}};
 const signed=e=>({"stripe-signature":"t="+now+",v1="+edgeFixtureHmac("sha256","whsec_fixture").update(now+"."+JSON.stringify(e)).digest("hex")});
 assert.equal((await customerEdge(req(signed(evt),evt),env,send,()=>now)).status,503);
 const active={...env,POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED:"true"};
 calls.length=0;
 assert.equal((await customerEdge(req({"stripe-signature":"invalid"},evt),active,send,()=>now)).status,400);
 assert.equal(calls.length,0);
 const legacy=structuredClone(evt);legacy.data.object.metadata.environment="pothead-test";
 assert.equal((await customerEdge(req(signed(legacy),legacy),active,send,()=>now)).status,200);
 assert.equal(calls.length,0);
 assert.equal((await customerEdge(req(signed(evt),evt),active,send,()=>now)).status,200);
 assert.equal(calls.length,1);
 assert.deepEqual(JSON.parse(calls[0].body),{p_action:"enqueue",p_payload:{event:evt.id,reservation:evt.data.object.client_reference_id,session:evt.data.object.id}});
 assert.equal((await customerEdge(req(signed(evt),evt),active,async()=>Response.json({error:"fixture"},{status:503}),()=>now)).status,503);
});

import {CHARACTERS,CHARACTER_BY_ID,CHARACTER_BY_ART,CHARACTER_MOMENTS,characterArtPath} from "../lib/characters.ts";
import {existsSync as brandAssetExists,readFileSync as readFixtureSource} from "node:fs";
test("PH-053A approved seven-character registry has unique identities, art and intentional experiences",()=>{
 assert.equal(CHARACTERS.length,7);
 for(const field of ["id","art","name","experience","phrase"])assert.equal(new Set(CHARACTERS.map(c=>c[field])).size,7);
 assert.deepEqual(CHARACTERS.filter(c=>c.lead).map(c=>c.id),["bud"]);
 assert.deepEqual(CHARACTERS.map(c=>c.name),["Bud the Spud","Dr. Mash","Spudnik","Buck Russet","Betty Baker","Sunny Sprout","Grumpy Gus"]);
 for(const c of CHARACTERS){assert.equal(CHARACTER_BY_ID[c.id],c);assert.equal(CHARACTER_BY_ART[c.art],c);assert.equal(brandAssetExists(new URL("../public"+characterArtPath(c.id),import.meta.url)),true);assert.equal("recipeKey" in c,false);}
 assert.deepEqual(Object.values(CHARACTER_MOMENTS).sort(),CHARACTERS.map(c=>c.id).sort());
});

import {orderCharacterMoment,soldOutCharacterMoment} from "../lib/characters.ts";
test("PH-053C verified fulfillment character messaging respects refund and uncertainty precedence",()=>{
 for(const state of ["confirmed","preparing","ready","collected"]){
  const m=orderCharacterMoment(state,{verified:true,refundState:"none"});
  assert.equal(m.id,state==="collected"?"sunny-sprout":"betty-baker");
  assert.equal(m.message.includes("Order up, sugar!"),state==="ready");
  for(const refundState of ["approved","creating","attached","succeeded","review","unknown"])assert.equal(orderCharacterMoment(state,{verified:true,refundState}),null);
  for(const opts of [{verified:false},{verified:true,uncertain:true},{verified:true,pendingRefundCents:1},{verified:true,refundedCents:1}])assert.equal(orderCharacterMoment(state,opts),null);
 }
 for(const state of ["cancelled","pending","paid","unstarted","released","unknown","toString",null])assert.equal(orderCharacterMoment(state,{verified:true}),null);
});
test("PH-053C Gus only responds to actual menu stock hints",()=>{
 assert.equal(soldOutCharacterMoment(["classic"],[],true),null);
 assert.equal(soldOutCharacterMoment(["classic"],["other"],true),null);
 assert.equal(soldOutCharacterMoment([],[],false),null);
 assert.equal(soldOutCharacterMoment(["classic"],["classic"],true).id,"grumpy-gus");
 assert.equal(soldOutCharacterMoment(["classic"],[],false).id,"grumpy-gus");
});

import {parseBrandCommand,readPublicBrand,publishedProfile,promotionsAt} from "../lib/brand-content.ts";
test("PH-053D2 brand projection rejects private metadata and invalid placement",()=>{
 const p={title:"Fictional teaser",body:"Test message",character:"spudnik",placement:"secret_stash"};
 const record={kind:"promotion",key:"teaser",revision:1,payload:p,displayOrder:1};
 const data=readPublicBrand({previewOnly:true,records:[record]});
 assert.equal(promotionsAt(data,"secret_stash")[0].title,p.title);
 assert.equal(publishedProfile(data,"bud").name,"Bud the Spud");
 for(const bad of [{...record,request_id:"private"},{...record,payload:{...p,character:"bud"}},{...record,payload:{...p,priceCents:1}}])assert.throws(()=>readPublicBrand({previewOnly:true,records:[bad]}));
 assert.deepEqual(parseBrandCommand({action:"read"}),{action:"read"});
 assert.throws(()=>parseBrandCommand({action:"read",extra:true}));
});

import {defaultDropRecipes,experimentLabel} from "../lib/menu-v2.ts";
test("PH-053D3A experiment recipes use the same immutable snapshot, quote, and item limit",()=>{
 const raw=savedMenu();raw.catalog["recipe:lab"]={revision:1,payload:{enabled:true,label:"Fixture experiment",priceCents:1499,slots:{butter:8,cheddar:16},description:"Fictional recipe",experimentNumber:1}};
 raw.selection.recipes.lab=1;
 const menu=snapshotMenu(raw,savedDrop),r=menu.catalog.recipes.find(x=>x.key==="lab");
 assert.equal(r.experimentNumber,1);assert.equal(r.description,"Fictional recipe");assert.equal(experimentLabel(r.experimentNumber),"Experiment #001");
 const d=newPotato("lab",menu.catalog,menu.availability);
 assert.equal(quotePotato(d,menu.availability,menu.catalog).subtotalCents,1499);
 assert.throws(()=>quoteBag([d,d],emptyExtras(),menu.availability,menu.catalog),/item limit/i);
 assert.deepEqual(defaultDropRecipes([{key:"classic",payload:{enabled:true}},{key:"lab",payload:{enabled:true,experimentNumber:1}},{key:"retired",payload:{enabled:false}}]),{classic:null});
 delete raw.selection.recipes.lab;
 assert.equal(snapshotMenu(raw,savedDrop).catalog.recipes.some(x=>x.key==="lab"),false);
 raw.selection.recipes.lab=1;raw.catalog["recipe:lab"].payload.experimentNumber=0;
 assert.throws(()=>snapshotMenu(raw,savedDrop),/Invalid experiment metadata/);
});

import {readDiscovery,dropMenuHref} from "../lib/drop-discovery.ts";
test("PH-053D3B discovery validates only bounded presentation fields",()=>{
 const drop={id:savedDrop.id,label:"Fixture drop",location:"Fixture location",pickupStart:"2027-01-09T23:00:00Z",pickupEnd:"2027-01-10T00:00:00Z",salesClose:"2027-01-09T22:00:00Z",state:"open",experiments:[{key:"lab",number:1,label:"Fixture experiment",description:"Test only",priceCents:1499,soldOut:false}]};
 assert.deepEqual(readDiscovery({previewOnly:true,drops:[drop]}),[drop]);
 assert.equal(dropMenuHref(drop.id,true),"/menu?customer=1&drop="+drop.id+"#lab-menu-heading");
 for(const bad of [{...drop,budget:{}},{...drop,experiments:[{...drop.experiments[0],supplier:"secret"}]},{...drop,state:"sold_out"},{...drop,id:"https://bad.example"}])assert.throws(()=>readDiscovery({previewOnly:true,drops:[bad]}));
});

import {campaignKey,brandEditorError} from "../lib/brand-content.ts";
test("PH-053D4 campaign editor generates safe keys and validates specific fields",()=>{
 const request="12345678-0000-4000-8000-000000000001";
 assert.equal(campaignKey("CLASSIFIED: Something is brewing",request),"classified-something-is-brewing-12345678");
 assert.equal(campaignKey("Title",request," Acceptance Test "),"acceptance-test");
 const p={title:"CLASSIFIED: Something is brewing",body:"Spudnik has intercepted a secret transmission from Dr. Mash’s laboratory.",character:"spudnik",placement:"secret_stash"};
 assert.equal(brandEditorError("promotion",p,null,null,0),null);
 assert.equal(brandEditorError("promotion",{...p,body:""},null,null,0),"Enter a campaign message.");
 for(const status of ["draft","published","archived"])assert.doesNotThrow(()=>parseBrandCommand({action:"save",request,kind:"promotion",key:campaignKey(p.title,request),expected:0,status,payload:p,starts:null,ends:null,drop:null,order:0}));
});

import {readExperimentArchive} from "../lib/experiment-archive.ts";
test("PH-053E2 historical archive rejects private metadata and duplicate experiments",()=>{const e={number:1,label:"Historical fixture",description:"Past recipe",releaseLabel:"Past drop",pickupEnd:"2026-01-01T20:00:00Z"};assert.deepEqual(readExperimentArchive({previewOnly:true,experiments:[e]}),[e]);for(const experiments of [[e,e],[{...e,orderId:"private"}],[{...e,pickupEnd:"invalid"}],[{...e,number:0}]])assert.throws(()=>readExperimentArchive({previewOnly:true,experiments}));});

import {customerBagKey,encodeCustomerBag,restoreCustomerBag} from "../lib/customer-bag-session.ts";
test("PH-054A3 customer bag restores only valid note-free published selections",()=>{
 const drop="11111111-1111-4111-8111-111111111111",version=drop+":1",catalog={...BASE_CATALOG,version};
 const stock={potatoAvailable:true,soldOutRecipes:[],soldOutToppings:[],soldOutSides:[],soldOutDrinks:[],dessertAvailable:true,containersAvailable:true};
 const bag=[newPotato("classic",catalog,a)],extras={sides:{},drinks:{bottled_water:1}};
 const raw=encodeCustomerBag(version,bag,extras);assert.ok(raw);
 assert.equal(customerBagKey(version),"pothead:v2:bag:"+drop);
 assert.equal(customerBagKey("demo"),null);
 const restored=restoreCustomerBag(raw,version,a,catalog,stock);assert.ok(restored);
 assert.equal(quoteBag(restored.potatoes,restored.extras,a,catalog).subtotalCents,999);
 assert.equal(restoreCustomerBag(raw,drop+":2",a,{...catalog,version:drop+":2"},stock),null);
 assert.equal(restoreCustomerBag(raw,version,a,catalog,{...stock,soldOutRecipes:["classic"]}),null);
 assert.equal(restoreCustomerBag(raw,version,a,catalog,{...stock,soldOutToppings:["bacon"]}),null);
 assert.equal(restoreCustomerBag(raw,version,a,catalog,{...stock,soldOutDrinks:["bottled_water"]}),null);
 assert.equal(restoreCustomerBag(raw,version,a,catalog,{...stock,potatoAvailable:false}),null);
 assert.equal(encodeCustomerBag(version,[{...bag[0],notes:"Private pickup note"}],extras),null);
 assert.equal(restoreCustomerBag(JSON.stringify({...JSON.parse(raw),priceCents:1}),version,a,catalog,stock),null);
 assert.equal(restoreCustomerBag("bad JSON",version,a,catalog,stock),null);
});

import {PAYMENT_STATUS_MAX_CHECKS,paymentStatusDelay} from "../lib/customer-status-poll.ts";
test("PH-053 pending customer confirmation has bounded fast then slower status reads",()=>{assert.equal(PAYMENT_STATUS_MAX_CHECKS,20);assert.equal(paymentStatusDelay(0),5000);assert.equal(paymentStatusDelay(5),5000);assert.equal(paymentStatusDelay(6),15000);assert.equal(Array.from({length:PAYMENT_STATUS_MAX_CHECKS},(_,i)=>paymentStatusDelay(i)).reduce((a,b)=>a+b,0),240000);});


test("customer recovery bounds burst work and continues after an individual failure",async()=>{
 const {id,row,facts}=customerTestFixture();
 const jobs=Array.from({length:5},(_,i)=>({id:"evt_burst_"+i,reservationId:id,sessionId:facts.id,kind:"webhook",lease:"lease_"+i,attempt:1}));
 const claimed=[],finished=[],failed=[],scheduled=[];
 const store={schedule:async limit=>{scheduled.push(limit);return jobs.length;},claim:async()=>{const j=jobs.shift()??null;if(j)claimed.push(j.id);return j;},finish:async j=>{finished.push(j.id);return {state:"done",code:"confirm_once"};},fail:async j=>{failed.push(j.id);}};
 const read=async reservation=>({id:reservation,stored:row});
 let reads=0;
 const provider={retrieve:async()=>{if(++reads===2)throw Error("fixture provider outage");return facts;}};
 assert.deepEqual(await customerRecoveryBatch(store,read,provider,3),{scheduled:5,completed:2,reviews:0,failed:1});
 assert.deepEqual(claimed,["evt_burst_0","evt_burst_1","evt_burst_2"]);
 assert.deepEqual(finished,["evt_burst_0","evt_burst_2"]);
 assert.deepEqual(failed,["evt_burst_1"]);
 assert.equal(jobs.length,2);
 assert.deepEqual(await customerRecoveryBatch(store,read,provider),{scheduled:2,completed:1,reviews:0,failed:0});
 assert.equal(jobs.length,1);
 assert.deepEqual(scheduled,[100,100]);
 for(const limit of [0,4,1.5,NaN])await assert.rejects(customerRecoveryBatch(store,read,provider,limit),/PH_INVALID_RECOVERY_LIMIT/);
 assert.deepEqual(scheduled,[100,100]);
});

test("PH-053F Edge heartbeat opt-in preserves idle worker response and fails open only for telemetry",async()=>{
 const origin="https://yozgttytfcfornpsxcie.supabase.co",url=origin+"/functions/v1/pothead-customer-sandbox",env={SUPABASE_URL:origin,SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture_0123456789"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:"a".repeat(64),POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED:"true"};
 const req=(action,authorized=true)=>new Request(url,{method:"POST",headers:authorized?{Authorization:"Bearer "+"a".repeat(64)}:{},body:JSON.stringify({action})});
 async function run(mode,action="tick",authorized=true){
  const calls=[];
  const send=async(u,init)=>{
   const name=u.split("/").at(-1),body=init.body?JSON.parse(init.body):null;
   calls.push({name,body});
   if(name==="pothead_menu_v2_customer_heartbeat_start")return mode==="start-failure"?new Response(null,{status:503}):Response.json("1");
   if(name==="pothead_menu_v2_customer_heartbeat_finish")return mode==="finish-failure"?new Response(null,{status:503}):Response.json(true);
   if(name==="account")return mode==="stripe-failure"?new Response(null,{status:503}):Response.json({object:"account",id:"acct_1UjDXh6fw1yRX0kQ"});
   if(name==="pothead_commerce_worker")return Response.json({code:"P0001",message:"PH_INVALID_WORKER_REQUEST"},{status:400});
   if(name==="pothead_menu_v2_customer_recovery_worker"&&body.p_action==="schedule")return Response.json(0);
   if((name==="pothead_menu_v2_customer_recovery_worker"||name==="pothead_menu_v2_customer_refund_worker")&&body.p_action==="claim")return Response.json(null);
   throw Error("unexpected fixture call");
  };
  const r=await customerEdge(req(action,authorized),{...env,...(mode==="off"?{}:{POTHEAD_MENU_V2_CUSTOMER_HEARTBEAT_ENABLED:"true"})},send);
  return {status:r.status,body:await r.text(),calls};
 }
 const baseline=await run("off");assert.equal(baseline.status,200);assert.equal(baseline.calls.filter(x=>x.name.includes("heartbeat")).length,0);
 for(const mode of ["on","start-failure","finish-failure"]){
  const r=await run(mode);assert.equal(r.status,baseline.status);assert.equal(r.body,baseline.body);
  assert.deepEqual(r.calls.filter(x=>!x.name.includes("heartbeat")).map(x=>x.name+JSON.stringify(x.body)).sort(),baseline.calls.map(x=>x.name+JSON.stringify(x.body)).sort());
  assert.equal(r.calls[0].name,"pothead_menu_v2_customer_heartbeat_start");
  if(mode==="start-failure")assert.equal(r.calls.filter(x=>x.name.endsWith("heartbeat_finish")).length,0);
  else assert.deepEqual(r.calls.at(-1),{name:"pothead_menu_v2_customer_heartbeat_finish",body:{p_ticket:"1",p_ok:true}});
 }
 const failure=await run("stripe-failure");assert.equal(failure.status,503);assert.deepEqual(failure.calls.at(-1).body,{p_ticket:"1",p_ok:false});
 const probe=await run("on","probe");assert.equal(probe.status,200);assert.equal(probe.calls.filter(x=>x.name.includes("heartbeat")).length,0);
 const denied=await run("on","tick",false);assert.equal(denied.status,401);assert.equal(denied.calls.length,0);
});


test("PH-053J candidate recovery admission preserves remaining deadline and stops after failure or review",async()=>{
 const {id,row,facts}=customerTestFixture();
 for(const [elapsed,budget,expected] of [[0,60000,true],[5000,60000,true],[5001,60000,false],[0,55000,true],[0,54999,false],[-1,60000,false],[NaN,60000,false],[0,Infinity,false],[0,60001,false]])assert.equal(customerRecoveryExtraClaimAllowed(elapsed,budget),expected);
 async function run(mode){
  let elapsed=1000,claims=0,finishes=0,fails=0;
  const store={schedule:async()=>2,claim:async()=>({id:"evt_guard_"+(++claims),reservationId:id,sessionId:facts.id,kind:"poll",lease:"fixture",attempt:1}),finish:async()=>{finishes++;elapsed+=mode==="slow"?6000:1000;return mode==="review"?{state:"review",code:"manual_review"}:{state:"done",code:"confirm_once"};},fail:async()=>{fails++;}};
  const result=await customerRecoveryBatch(store,async()=>({id,stored:row}),{retrieve:async()=>{if(mode==="failure")throw Error("provider unavailable");return facts;}},2,()=>customerRecoveryExtraClaimAllowed(elapsed,60000));
  return {claims,finishes,fails,result};
 }
 assert.equal((await run("fast")).claims,2);
 assert.equal((await run("slow")).claims,1);
 const failed=await run("failure");assert.equal(failed.claims,1);assert.equal(failed.fails,1);assert.equal(failed.result.failed,1);
 const review=await run("review");assert.equal(review.claims,1);assert.equal(review.result.reviews,1);
});


test("PH-053J bounded payment transport preserves cancellation and refuses expired or invalid budgets",async()=>{
 let clock=0,calls=0;const controller=new AbortController();
 const budget=customerRecoveryTickBudget(async(_input,init)=>{calls++;assert.ok(init.signal instanceof AbortSignal);assert.equal(init.signal.aborted,false);return Response.json(true);},0,()=>clock);
 assert.equal(budget.canClaim(),true);clock=15000;assert.equal(budget.canClaim(),true);clock=15001;assert.equal(budget.canClaim(),false);
 await budget.send("https://fixture.invalid",{signal:controller.signal});assert.equal(calls,1);
 controller.abort();await assert.rejects(budget.send("https://fixture.invalid",{signal:controller.signal}));assert.equal(calls,1);
 clock=45000;await assert.rejects(budget.send("https://fixture.invalid"),/PH_CUSTOMER_RECOVERY_DEADLINE/);assert.equal(calls,1);
 clock=-1;assert.equal(budget.canClaim(),false);await assert.rejects(budget.send("https://fixture.invalid"),/PH_CUSTOMER_RECOVERY_DEADLINE/);
});

test("PH-053J Edge bounded batch is opt-in, preserves one refund claim and declines unsafe extra work",async()=>{
 const origin="https://yozgttytfcfornpsxcie.supabase.co",url=origin+"/functions/v1/pothead-customer-sandbox",env={SUPABASE_URL:origin,SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture_0123456789"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:"a".repeat(64),POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED:"true"};
 const {id}=customerTestFixture();
 async function run(mode){
  let clock=0,claims=0,refunds=0,finished=0;const send=async(u,init)=>{
   const name=u.split("/").at(-1),body=init.body?JSON.parse(init.body):null;
   if(name==="account")return Response.json({object:"account",id:"acct_1UjDXh6fw1yRX0kQ"});
   if(name==="pothead_menu_v2_customer_refund_worker"&&body.p_action==="claim"){refunds++;return Response.json(null);}
   if(name==="pothead_menu_v2_customer_recovery_worker"){
    if(body.p_action==="schedule"){if(mode==="too-late")clock=16000;return Response.json(2);}
    if(body.p_action==="claim"){claims++;return Response.json({id:"recover_fixture_"+claims,reservationId:id,sessionId:null,kind:"unsent",lease:"fixture",attempt:1});}
    if(body.p_action==="finish"){finished++;if(mode==="slow")clock=16000;return Response.json({state:"done",code:"unsent_released"});}
   }
   throw Error("unexpected fixture call");
  };
  const r=await customerEdge(new Request(url,{method:"POST",headers:{Authorization:"Bearer "+"a".repeat(64)},body:JSON.stringify({action:"tick"})}),{...env,...(mode==="off"?{}:{POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED:"true"})},send,()=>1800000000,()=>clock);
  return {status:r.status,claims,refunds,finished};
 }
 assert.deepEqual(await run("off"),{status:200,claims:1,refunds:1,finished:1});
 assert.deepEqual(await run("fast"),{status:200,claims:2,refunds:1,finished:2});
 assert.deepEqual(await run("slow"),{status:200,claims:1,refunds:1,finished:1});
 assert.deepEqual(await run("too-late"),{status:503,claims:0,refunds:1,finished:0});
});

test("PH-053J bounded batch Edge entrypoint forwards exact opt-in and no alternate flag",()=>{
 const source=readFixtureSource(new URL("../supabase/functions/pothead-customer-sandbox/index.ts",import.meta.url),"utf8");
 assert.match(source,/POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED:Deno\.env\.get\("POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED"\)/);
 const env={SUPABASE_URL:"https://yozgttytfcfornpsxcie.supabase.co",SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture_0123456789"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:"a".repeat(64)};
 for(const value of [undefined,"false","1","TRUE"," true"])assert.equal(customerEdgeConfig({...env,POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED:value}).boundedBatch,false);
 assert.equal(customerEdgeConfig({...env,POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED:"true"}).boundedBatch,true);
});


test("PH-053J.7 bounded Edge paid-session recovery performs only verified retrieval and fenced completion",async()=>{
 const origin="https://yozgttytfcfornpsxcie.supabase.co",url=origin+"/functions/v1/pothead-customer-sandbox",env={SUPABASE_URL:origin,SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture_0123456789"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:"a".repeat(64),POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED:"true",POTHEAD_MENU_V2_CUSTOMER_HEARTBEAT_ENABLED:"true",POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED:"true"};
 const {id,row,facts}=customerTestFixture();
 const ids=[id,"66666666-6666-4666-8666-666666666666"];
 const sids=[facts.id,"cs_test_CustomerFixtureTwo"];
 async function run(mode){
  let clock=0,claims=0,reads=0,retrievals=0,refunds=0;const finished=[],failed=[],heartbeat=[];
  const send=async(u,init)=>{
   const name=u.split("/").at(-1),body=init.body?JSON.parse(init.body):null;
   assert.ok(init.signal instanceof AbortSignal);
   if(name==="account")return Response.json({object:"account",id:"acct_1UjDXh6fw1yRX0kQ"});
   if(name==="pothead_menu_v2_customer_heartbeat_start")return Response.json("1");
   if(name==="pothead_menu_v2_customer_heartbeat_finish"){heartbeat.push(body);return Response.json(true);}
   if(name==="pothead_menu_v2_customer_refund_worker"&&body.p_action==="claim"){refunds++;return Response.json(null);}
   if(name==="pothead_menu_v2_customer_settlement_worker"){
    assert.equal(body.p_action,"read");const i=reads++;assert.equal(body.p_id,ids[i]);
    return Response.json({id:ids[i],state:"attached",stored:{...row,reservation_id:ids[i],phase:"attached",session_id:sids[i]}});
   }
   if(u.startsWith("https://api.stripe.com/v1/checkout/sessions/")){
    const i=retrievals++;assert.equal(init.method,"GET");assert.equal(name,sids[i]);assert.equal(init.body,undefined);
    if(mode==="provider-failure")return Response.json({}, {status:503});
    if(mode==="slow")clock=16000;
    const paid={...facts,id:sids[i],client_reference_id:ids[i],metadata:{...facts.metadata,reservation_id:ids[i]},status:"complete",payment_status:"paid",payment_intent:"pi_Fixture"+i};
    return Response.json(mode==="wrong-amount"?{...paid,amount_total:1}:paid);
   }
   if(name==="pothead_menu_v2_customer_recovery_worker"){
    if(body.p_action==="schedule")return Response.json(2);
    if(body.p_action==="claim"){const i=claims++;assert.ok(i<2);return Response.json({id:"evt_fixture_"+i,reservationId:ids[i],sessionId:sids[i],kind:"webhook",lease:"lease_"+i,attempt:1});}
    if(body.p_action==="finish"){const i=finished.length;assert.equal(body.p_payload.job,"evt_fixture_"+i);assert.equal(body.p_payload.lease,"lease_"+i);assert.equal(body.p_payload.facts.id,sids[i]);assert.equal(body.p_payload.facts.payment_intent,"pi_Fixture"+i);finished.push(i);return Response.json({state:"done",code:"confirm_once"});}
    if(body.p_action==="fail"){failed.push(body.p_payload);return Response.json("queued");}
   }
   throw Error("unexpected fixture call");
  };
  const res=await customerEdge(new Request(url,{method:"POST",headers:{Authorization:"Bearer "+"a".repeat(64)},body:JSON.stringify({action:"tick"})}),env,send,()=>1800000000,()=>clock);
  return {status:res.status,claims,reads,retrievals,refunds,finished,failed,heartbeat};
 }
 const success={status:200,claims:2,reads:2,retrievals:2,refunds:1,finished:[0,1],failed:[],heartbeat:[{p_ticket:"1",p_ok:true}]};
 assert.deepEqual(await run("fast"),success);
 assert.deepEqual(await run("slow"),{...success,claims:1,reads:1,retrievals:1,finished:[0]});
 for(const mode of ["provider-failure","wrong-amount"])assert.deepEqual(await run(mode),{...success,status:503,claims:1,reads:1,retrievals:1,finished:[],failed:[{job:"evt_fixture_0",lease:"lease_0"}],heartbeat:[{p_ticket:"1",p_ok:false}]});
});

test("PH-053J.9 fifty distinct payment events drain in twenty-five bounded virtual ticks",async()=>{
 const {row,facts}=customerTestFixture(),origin="https://yozgttytfcfornpsxcie.supabase.co",url=origin+"/functions/v1/pothead-customer-sandbox";
 const env={SUPABASE_URL:origin,SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture_0123456789"}),POTHEAD_STRIPE_SECRET_KEY:"sk_test_fixture",POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET:"whsec_fixture",POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET:"a".repeat(64),POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED:"true",POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED:"true"};
 const jobs=Array.from({length:50},(_,i)=>({id:"evt_burst_"+i,reservationId:"77777777-7777-4777-8777-"+String(i+1).padStart(12,"0"),sessionId:"cs_test_Burst"+i,kind:"poll",lease:"lease_"+i,attempt:1}));
 const pending=[...jobs],completed=new Set();let claimed=0,retrieved=0,refunds=0;
 const send=async(u,init)=>{
  const name=u.split("/").at(-1),body=init.body?JSON.parse(init.body):null;
  if(name==="account")return Response.json({object:"account",id:"acct_1UjDXh6fw1yRX0kQ"});
  if(name==="pothead_menu_v2_customer_refund_worker"&&body.p_action==="claim"){refunds++;return Response.json(null);}
  if(name==="pothead_menu_v2_customer_settlement_worker"){const j=jobs.find(j=>j.reservationId===body.p_id);assert.equal(body.p_action,"read");assert.ok(j);return Response.json({id:j.reservationId,state:"attached",stored:{...row,reservation_id:j.reservationId,phase:"attached",session_id:j.sessionId}});}
  if(u.startsWith("https://api.stripe.com/v1/checkout/sessions/")){const j=jobs.find(j=>j.sessionId===name);assert.ok(j);assert.equal(init.method,"GET");retrieved++;return Response.json({...facts,id:j.sessionId,client_reference_id:j.reservationId,metadata:{...facts.metadata,reservation_id:j.reservationId},status:"complete",payment_status:"paid",payment_intent:"pi_Burst"+jobs.indexOf(j)});}
  if(name==="pothead_menu_v2_customer_recovery_worker"){
   if(body.p_action==="schedule")return Response.json(0);
   if(body.p_action==="claim"){const j=pending.shift()??null;if(j)claimed++;return Response.json(j);}
   if(body.p_action==="finish"){const j=jobs.find(j=>j.id===body.p_payload.job);assert.ok(j);assert.equal(body.p_payload.lease,j.lease);assert.equal(body.p_payload.facts.id,j.sessionId);assert.equal(body.p_payload.facts.client_reference_id,j.reservationId);assert.equal(completed.has(j.id),false);completed.add(j.id);return Response.json({state:"done",code:"confirm_once"});}
  }
  throw Error("unexpected fixture call");
 };
 const tick=()=>customerEdge(new Request(url,{method:"POST",headers:{Authorization:"Bearer "+"a".repeat(64)},body:JSON.stringify({action:"tick"})}),env,send,()=>1800000000,()=>0);
 for(let i=1;i<=25;i++){const res=await tick();assert.equal(res.status,200);assert.equal((await res.json()).payment.completed,2);assert.equal(completed.size,i*2);}
 assert.equal(pending.length,0);assert.equal(claimed,50);assert.equal(retrieved,50);assert.equal(refunds,25);
 const idle=await tick();assert.equal(idle.status,200);assert.equal((await idle.json()).payment.completed,0);assert.equal(completed.size,50);
});

import {categoryTaxParityCandidate,compareTaxParity} from "../lib/menu-v2-tax-parity.ts";
const parityCategory={id:"fictional_category_fixture",revision:1,mode:"configured",rateBasisPoints:825,rounding:"line_half_up",taxable:{potato:true,topping:true,container:true,combo:true,side:true,drink:false}};
function parityFixture(){
 const {q,k}=amountFixture(),candidate=categoryTaxParityCandidate(q,k,parityCategory),amounts=candidate.amounts;
 // Independently recompute the calculator-shaped fixture with integer arithmetic.
 const lines=candidate.calculatorLines, taxable=lines.filter(l=>parityCategory.taxable[l.kind]);
 const subtotalCents=lines.reduce((n,l)=>n+l.cents,0),taxableCents=taxable.reduce((n,l)=>n+l.cents,0);
 const taxCents=taxable.reduce((n,l)=>n+Number((BigInt(l.cents)*825n+5000n)/10000n),0);
 const calculator={subtotalCents,taxableCents,taxCents,totalCents:subtotalCents+taxCents,previewOnly:true};
 const observation={environment:"fictional_tax_parity",currency:"usd",livemode:false,complete:true,subtotalCents,taxCents,totalCents:subtotalCents+taxCents,discountCents:0,shippingCents:0,lines:lines.filter(l=>l.cents>0).map(l=>{const tax=parityCategory.taxable[l.kind]?Number((BigInt(l.cents)*825n+5000n)/10000n):0;return {reference:l.id,subtotalCents:l.cents,taxCents:tax,totalCents:l.cents+tax};})};
 return {q,k,candidate,amounts,calculator,observation};
}
test("PAY-07 fictional category mapping covers potato, topping, container, combo, side and drink without enabling checkout",()=>{
 const {q,k,candidate,amounts,calculator,observation}=parityFixture();
 assert.deepEqual(new Set(candidate.calculatorLines.map(l=>l.kind)),new Set(["potato","topping","container","combo","side","drink"]));
 assert.equal(amounts.lines.filter(l=>l.kind==="drink").every(l=>l.taxable===false),true);
 assert.equal(amounts.subtotalCents,2794);
 assert.equal(calculator.taxableCents,2495);
 assert.ok(amounts.taxCents>0);
 assert.deepEqual(compareTaxParity(amounts,calculator,observation),{matched:true,reason:"fictional_calculation_match"});
 assert.throws(()=>categoryTaxParityCandidate(q,k,{...parityCategory,taxable:{potato:true}}),/PH_TAX_PARITY_CANDIDATE_INVALID/);
 assert.throws(()=>categoryTaxParityCandidate(q,k,{...parityCategory,rateBasisPoints:0}),/PH_TAX_PARITY_CANDIDATE_INVALID/);
 assert.throws(()=>customerTestSessionParameters({reservation_id:"55555555-5555-4555-8555-555555555555",amounts,created_epoch:1800000000,expires_epoch:1800002100,return_origin:CUSTOMER_TEST_ORIGIN,phase:"creating",session_id:null}),/PH_INVALID_V2_PAYMENT_QUOTE/);
});
test("PAY-07 mismatched independent calculation, provider totals, currency and incomplete observations fail closed",()=>{
 const {amounts,calculator,observation}=parityFixture();
 assert.equal(compareTaxParity(amounts,{...calculator,taxableCents:calculator.taxableCents+1},observation).reason,"calculator_mismatch");
 for(const bad of [{...observation,taxCents:0},{...observation,livemode:true},{...observation,complete:false},{...observation,currency:"eur"},{...observation,discountCents:1},{...observation,environment:"pothead-v2-customer-test"}])assert.equal(compareTaxParity(amounts,calculator,bad).reason,"provider_totals_mismatch");
 assert.throws(()=>compareTaxParity({...amounts,taxCents:amounts.taxCents+1,totalCents:amounts.totalCents+1},calculator,observation),/PH_INVALID_V2_PAYMENT_QUOTE/);
});
test("PAY-07 aggregate equality cannot hide swapped tax allocation or duplicate charge references",()=>{
 const {amounts,calculator,observation}=parityFixture();
 const bad=structuredClone(observation);const taxed=bad.lines.find(l=>l.taxCents>0),untaxed=bad.lines.find(l=>l.taxCents===0);
 taxed.taxCents--;taxed.totalCents--;untaxed.taxCents++;untaxed.totalCents++;
 assert.equal(compareTaxParity(amounts,calculator,bad).reason,"provider_lines_mismatch");
 const duplicate=structuredClone(observation);duplicate.lines[1].reference=duplicate.lines[0].reference;
 assert.equal(compareTaxParity(amounts,calculator,duplicate).reason,"provider_lines_mismatch");
 assert.equal(compareTaxParity(amounts,calculator,{...observation,lines:[...observation.lines].reverse()}).matched,true);
});
test("PAY-07 order-level rounding with an unallocated cent does not claim line parity",()=>{
 const amounts={currency:"usd",version:2,policy:{id:"rounding_fixture",revision:1,mode:"configured",rateBasisPoints:825,rounding:"order_half_up"},lines:[{id:"a",kind:"potato",key:"classic",label:"Fixture A",cents:6,taxable:true},{id:"b",kind:"topping",key:"bacon",label:"Fixture B",cents:6,taxable:true},{id:"c",kind:"drink",key:"water",label:"Fixture C",cents:100,taxable:false}],subtotalCents:112,taxableCents:12,taxCents:1,totalCents:113};
 const calculator={subtotalCents:112,taxableCents:12,taxCents:1,totalCents:113,previewOnly:true};
 assert.equal(compareTaxParity(amounts,calculator,{}).reason,"rounding_allocation_unverified");
});

import {normalizeFictionalStripeTaxObservation} from "../lib/menu-v2-stripe-tax-observation.ts";
function stripeTaxShapeFixture(){
 const {amounts,calculator,observation}=parityFixture();
 const experimentId="55555555-5555-4555-8555-555555555555",sessionId="cs_test_TaxFixture";
 const bindings=observation.lines.map((l,i)=>({priceId:"price_Fixture"+i,reference:l.reference}));
 const session={object:"checkout.session",id:sessionId,livemode:false,mode:"payment",currency:"usd",status:"open",payment_status:"unpaid",payment_intent:null,client_reference_id:experimentId,metadata:{environment:"fictional_tax_parity",experiment_id:experimentId},automatic_tax:{enabled:false},amount_subtotal:observation.subtotalCents,amount_total:observation.totalCents,total_details:{amount_tax:observation.taxCents,amount_discount:0,amount_shipping:0}};
 const page={object:"list",has_more:false,url:"/v1/checkout/sessions/"+sessionId+"/line_items",data:observation.lines.map((l,i)=>({object:"item",id:"li_Fixture"+i,quantity:1,currency:"usd",amount_discount:0,amount_subtotal:l.subtotalCents,amount_tax:l.taxCents,amount_total:l.totalCents,price:{object:"price",id:bindings[i].priceId,livemode:false,currency:"usd",type:"one_time",billing_scheme:"per_unit",tax_behavior:"exclusive",unit_amount:l.subtotalCents}}))};
 return {amounts,calculator,observation,input:{experimentId,sessionId,bindings,session,page}};
}
test("PAY-07 normalized fictional Stripe line list requires complete unique trusted price bindings",()=>{
 const {amounts,calculator,observation,input}=stripeTaxShapeFixture();
 const normalized=normalizeFictionalStripeTaxObservation(amounts,input);
 assert.deepEqual(normalized,observation);
 assert.equal(compareTaxParity(amounts,calculator,normalized).matched,true);
 assert.equal(compareTaxParity(amounts,calculator,normalizeFictionalStripeTaxObservation(amounts,{...input,page:{...input.page,data:[...input.page.data].reverse()}})).matched,true);
 const bad=structuredClone(input);bad.bindings[1].priceId=bad.bindings[0].priceId;
 assert.throws(()=>normalizeFictionalStripeTaxObservation(amounts,bad),/PH_TAX_OBSERVATION_INVALID/);
});
test("PAY-07 parser rejects live, paid, foreign, partial, discounted or inclusive evidence",()=>{
 const {amounts,input}=stripeTaxShapeFixture();
 const mutations=[
  x=>{x.session.livemode=true;},x=>{x.session.payment_status="paid";},x=>{x.session.payment_intent="pi_Fixture";},x=>{x.session.metadata.environment="pothead-v2-customer-test";},
  x=>{x.page.has_more=true;},x=>{x.page.url="/v1/checkout/sessions/cs_test_Other/line_items";},x=>{x.page.data.pop();},x=>{x.page.data[0].price.tax_behavior="inclusive";},x=>{x.page.data[0].amount_discount=1;},x=>{x.page.data[0].price.livemode=true;},x=>{x.page.data[0].quantity=2;},x=>{x.page.data[0].price.id="price_Unknown";},x=>{x.page.data[1].id=x.page.data[0].id;},x=>{x.session.amount_total++;}];
 for(const mutate of mutations){const bad=structuredClone(input);mutate(bad);assert.throws(()=>normalizeFictionalStripeTaxObservation(amounts,bad),/PH_TAX_OBSERVATION_INVALID/);}
});
test("PAY-07 normalized Stripe-shaped equal totals still require exact allocation",()=>{
 const {amounts,calculator,input}=stripeTaxShapeFixture();
 const bad=structuredClone(input),taxed=bad.page.data.find(l=>l.amount_tax>0),untaxed=bad.page.data.find(l=>l.amount_tax===0);
 taxed.amount_tax--;taxed.amount_total--;untaxed.amount_tax++;untaxed.amount_total++;
 assert.equal(compareTaxParity(amounts,calculator,normalizeFictionalStripeTaxObservation(amounts,bad)).reason,"provider_lines_mismatch");
});

import {previewTaxRefund} from "../lib/menu-v2-tax-refund-preview.ts";
test("PAY-07 offline whole-line refund preserves original subtotal and tax for full or partial reversal",()=>{
 const {amounts,calculator,observation}=parityFixture();
 const all=observation.lines.map(l=>l.reference);
 const full=previewTaxRefund(amounts,calculator,observation,[],{requestId:"full_fixture",references:all});
 assert.deepEqual(full.proposed,{subtotalCents:amounts.subtotalCents,taxCents:amounts.taxCents,totalCents:amounts.totalCents});
 assert.equal(full.fullOriginalRefund,true);assert.equal(full.remaining.totalCents,0);assert.equal(full.previewOnly,true);
 const taxed=observation.lines.find(l=>l.taxCents>0),untaxed=observation.lines.find(l=>l.taxCents===0);
 const partial=previewTaxRefund(amounts,calculator,observation,[],{requestId:"partial_fixture",references:[taxed.reference,untaxed.reference]});
 assert.equal(partial.proposed.taxCents,taxed.taxCents);assert.equal(partial.proposed.totalCents,taxed.totalCents+untaxed.totalCents);
 assert.equal(partial.remaining.totalCents+partial.proposed.totalCents,amounts.totalCents);
 assert.equal(partial.fullOriginalRefund,false);
});
test("PAY-07 pending and succeeded refunds reserve original lines; failed refund can be replaced only under new identity",()=>{
 const {amounts,calculator,observation}=parityFixture(),[a,b,c]=observation.lines;
 const history=[{requestId:"first",providerRefundId:"re_First",state:"succeeded",lines:[a],amountCents:a.totalCents},{requestId:"second",providerRefundId:"re_Second",state:"pending",lines:[b],amountCents:b.totalCents},{requestId:"third",providerRefundId:"re_Third",state:"failed",lines:[c],amountCents:c.totalCents}];
 const result=previewTaxRefund(amounts,calculator,observation,history,{requestId:"fourth",references:[c.reference]});
 assert.equal(result.refunded.totalCents,a.totalCents);assert.equal(result.reserved.taxCents,b.taxCents);
 assert.equal(result.proposed.totalCents,c.totalCents);
 assert.equal(result.refunded.totalCents+result.reserved.totalCents+result.proposed.totalCents+result.remaining.totalCents,amounts.totalCents);
 for(const request of [{requestId:"new",references:[a.reference]},{requestId:"new",references:[b.reference]},{requestId:"third",references:[c.reference]},{requestId:"new",references:[c.reference,c.reference]},{requestId:"new",references:["unknown"]}])assert.throws(()=>previewTaxRefund(amounts,calculator,observation,history,request),/PH_TAX_REFUND_PREVIEW_INVALID/);
});
test("PAY-07 refund preview rejects contradictory history, wrong gross, duplicate provider identities and unverified tax allocation",()=>{
 const {amounts,calculator,observation}=parityFixture(),[a,b]=observation.lines;
 const first={requestId:"first",providerRefundId:"re_First",state:"succeeded",lines:[a],amountCents:a.totalCents};
 const req={requestId:"new",references:[b.reference]};
 for(const history of [[{...first,amountCents:1}],[first,{...first,requestId:"duplicate"}],[first,{...first,requestId:"other",providerRefundId:"re_Other",state:"pending"}],[{...first,lines:[{...a,taxCents:a.taxCents+1}]}]])assert.throws(()=>previewTaxRefund(amounts,calculator,observation,history,req),/PH_TAX_REFUND_PREVIEW_INVALID/);
 assert.throws(()=>previewTaxRefund(amounts,calculator,{...observation,complete:false},[],req),/PH_TAX_REFUND_PREVIEW_INVALID/);
});

import {previewGroupedTaxRefund} from "../lib/menu-v2-tax-refund-groups.ts";
test("PAY-07 grouped refund keeps potato base, toppings, container and combo together",()=>{
 const {amounts,calculator,observation}=parityFixture();
 const refs=observation.lines.filter(l=>l.reference.startsWith("p1:")).map(l=>l.reference);
 assert.ok(refs.length>=3);
 const result=previewGroupedTaxRefund(amounts,calculator,observation,[],{requestId:"ticket",references:refs});
 assert.equal(result.grouping,"fictional_whole_ticket");
 assert.deepEqual(result.groups,[{group:"p1",references:refs}]);
 assert.equal(result.proposed.totalCents,observation.lines.filter(l=>refs.includes(l.reference)).reduce((n,l)=>n+l.totalCents,0));
 for(const subset of [[refs[0]],refs.slice(1)])assert.throws(()=>previewGroupedTaxRefund(amounts,calculator,observation,[],{requestId:"partial",references:subset}),/PH_TAX_REFUND_GROUP_INVALID/);
 const all=previewGroupedTaxRefund(amounts,calculator,observation,[],{requestId:"all",references:observation.lines.map(l=>l.reference)});
 assert.equal(all.fullOriginalRefund,true);
});
test("PAY-07 grouped refund preserves standalone extra and rejects incomplete historical ticket allocations",()=>{
 const {amounts,calculator,observation}=parityFixture();
 const extra=observation.lines.find(l=>l.reference.startsWith("side:")),ticket=observation.lines.filter(l=>l.reference.startsWith("p1:"));
 assert.ok(extra&&ticket.length>1);
 const request={requestId:"extra",references:[extra.reference]};
 assert.equal(previewGroupedTaxRefund(amounts,calculator,observation,[],request).proposed.totalCents,extra.totalCents);
 const history={requestId:"past",providerRefundId:"re_Past",state:"succeeded",lines:ticket,amountCents:ticket.reduce((n,l)=>n+l.totalCents,0)};
 const result=previewGroupedTaxRefund(amounts,calculator,observation,[history],request);
 assert.equal(result.refunded.totalCents,history.amountCents);
 for(const state of ["pending","succeeded","failed","canceled"]){
  const partial={...history,state,lines:[ticket[0]],amountCents:ticket[0].totalCents};
  assert.throws(()=>previewGroupedTaxRefund(amounts,calculator,observation,[partial],request),/PH_TAX_REFUND_GROUP_INVALID/);
 }
});
test("PAY-07 grouped refund fails closed on inconsistent charge identifiers and kinds",()=>{
 const {amounts,calculator,observation}=parityFixture();
 const refs=observation.lines.map(l=>l.reference);
 const bad=structuredClone(amounts);bad.lines.find(l=>l.id==="p1:base").kind="side";
 assert.throws(()=>previewGroupedTaxRefund(bad,calculator,observation,[],{requestId:"wrong_kind",references:refs}),/PH_TAX_REFUND_GROUP_INVALID/);
 const changed=structuredClone(amounts),observed=structuredClone(observation);
 changed.lines.find(l=>l.id==="p1:base").id="p2:base";
 observed.lines.find(l=>l.reference==="p1:base").reference="p2:base";
 // The remainder of ticket 1 now lacks its base. Arithmetic still matches.
 assert.equal(compareTaxParity(changed,calculator,observed).matched,true);
 assert.throws(()=>previewGroupedTaxRefund(changed,calculator,observed,[],{requestId:"orphan",references:observed.lines.map(l=>l.reference)}),/PH_TAX_REFUND_GROUP_INVALID/);
});

import {fictionalTaxManifestDigest,verifyFictionalTaxManifest} from "../lib/menu-v2-tax-manifest.ts";
test("PAY-07 immutable experiment manifest binds exact quote, session and price identities",()=>{
 const {amounts,calculator,observation,input}=stripeTaxShapeFixture();
 const digest=fictionalTaxManifestDigest(amounts,input);
 assert.match(digest,/^[a-f0-9]{64}$/);
 assert.equal(fictionalTaxManifestDigest(amounts,{...input,bindings:[...input.bindings].reverse()}),digest);
 const result=verifyFictionalTaxManifest(amounts,calculator,input,digest);
 assert.equal(result.previewOnly,true);assert.deepEqual(result.observation,observation);assert.equal(result.parity.matched,true);
});
test("PAY-07 manifest rejects coordinated price and session substitution and changed policy revision",()=>{
 const {amounts,calculator,input}=stripeTaxShapeFixture(),digest=fictionalTaxManifestDigest(amounts,input);
 const bad=structuredClone(input);bad.bindings[0].priceId="price_Substitute";bad.page.data[0].price.id="price_Substitute";
 assert.doesNotThrow(()=>normalizeFictionalStripeTaxObservation(amounts,bad));
 assert.throws(()=>verifyFictionalTaxManifest(amounts,calculator,bad,digest),/PH_TAX_MANIFEST_INVALID/);
 const other=structuredClone(input);other.sessionId="cs_test_Other";other.session.id=other.sessionId;other.page.url="/v1/checkout/sessions/"+other.sessionId+"/line_items";
 assert.throws(()=>verifyFictionalTaxManifest(amounts,calculator,other,digest),/PH_TAX_MANIFEST_INVALID/);
 const revised={...amounts,policy:{...amounts.policy,revision:amounts.policy.revision+1}};
 assert.throws(()=>verifyFictionalTaxManifest(revised,calculator,input,digest),/PH_TAX_MANIFEST_INVALID/);
 assert.throws(()=>verifyFictionalTaxManifest(amounts,calculator,input,"0".repeat(64)),/PH_TAX_MANIFEST_INVALID/);
});
test("PAY-07 valid manifest never overrides incomplete provider evidence or calculator mismatch",()=>{
 const {amounts,calculator,input}=stripeTaxShapeFixture(),digest=fictionalTaxManifestDigest(amounts,input);
 const incomplete={...input,page:{...input.page,has_more:true}};
 assert.throws(()=>verifyFictionalTaxManifest(amounts,calculator,incomplete,digest),/PH_TAX_OBSERVATION_INVALID/);
 const result=verifyFictionalTaxManifest(amounts,{...calculator,totalCents:calculator.totalCents+1},input,digest);
 assert.equal(result.parity.matched,false);assert.equal(result.parity.reason,"calculator_mismatch");
});

test("PAY-07 manifest uses the actual string catalog version and rejects version substitution",()=>{
 const {amounts,calculator,input}=stripeTaxShapeFixture();
 assert.equal(typeof amounts.version,"string");
 const digest=fictionalTaxManifestDigest(amounts,input);
 assert.notEqual(fictionalTaxManifestDigest({...amounts,version:amounts.version+"_changed"},input),digest);
 assert.throws(()=>verifyFictionalTaxManifest({...amounts,version:amounts.version+"_changed"},calculator,input,digest),/PH_TAX_MANIFEST_INVALID/);
 for(const version of ["","   ",2,null,"x".repeat(201)])assert.throws(()=>fictionalTaxManifestDigest({...amounts,version},input),/PH_TAX_MANIFEST_INVALID/);
});

import {planFictionalTaxExperiment} from "../lib/menu-v2-tax-experiment-plan.ts";
test("PAY-07 offline experiment plan declares expected mixed tax line evidence and denies execution",()=>{
 const {amounts,calculator,observation}=parityFixture();
 const plan=planFictionalTaxExperiment("55555555-5555-4555-8555-555555555555",amounts,calculator);
 assert.equal(plan.ready,true);assert.equal(plan.previewOnly,true);
 assert.equal(plan.limits.paymentAllowed,false);assert.equal(plan.limits.providerExecutionAuthorized,false);assert.equal(plan.limits.customerOrderAllowed,false);
 assert.equal(plan.lines.length,observation.lines.length);
 assert.deepEqual(plan.lines.map(({reference,subtotalCents,taxCents,totalCents})=>({reference,subtotalCents,taxCents,totalCents})),observation.lines);
 assert.equal(plan.totals.totalCents,amounts.totalCents);
 assert.equal(planFictionalTaxExperiment("55555555-5555-4555-8555-555555555555",amounts,{...calculator,taxCents:0}).ready,false);
});
test("PAY-07 experiment plan rejects absent mixed tax coverage and unresolved rounding",()=>{
 const id="55555555-5555-4555-8555-555555555555";
 const amounts={currency:"usd",version:"rounding_fixture",policy:{id:"rounding_fixture",revision:1,mode:"configured",rateBasisPoints:825,rounding:"order_half_up"},lines:[{id:"a",kind:"potato",key:"classic",label:"Fixture A",cents:6,taxable:true},{id:"b",kind:"topping",key:"bacon",label:"Fixture B",cents:6,taxable:true},{id:"c",kind:"drink",key:"water",label:"Fixture C",cents:100,taxable:false}],subtotalCents:112,taxableCents:12,taxCents:1,totalCents:113};
 const calculator={subtotalCents:112,taxableCents:12,taxCents:1,totalCents:113,previewOnly:true};
 assert.deepEqual(planFictionalTaxExperiment(id,amounts,calculator),{previewOnly:true,ready:false,reason:"rounding_allocation_unverified"});
 const allTaxed={...amounts,lines:amounts.lines.map(l=>({...l,taxable:true})),taxableCents:112,taxCents:9,totalCents:121};
 assert.throws(()=>planFictionalTaxExperiment(id,allTaxed,{...calculator,taxableCents:112,taxCents:9,totalCents:121}),/PH_TAX_EXPERIMENT_PLAN_INVALID/);
 assert.throws(()=>planFictionalTaxExperiment(id,{...amounts,lines:amounts.lines.map(l=>({...l,kind:"unknown"}))},calculator),/PH_TAX_EXPERIMENT_PLAN_INVALID/);
});

import {createOfflineTaxExperiment} from "../lib/menu-v2-tax-experiment-state.ts";
test("PAY-07 offline experiment lifecycle binds once and records a single matching observation",()=>{
 const {amounts,calculator,input,observation}=stripeTaxShapeFixture();
 const c=createOfflineTaxExperiment(input.experimentId,amounts,calculator);
 assert.equal(c.snapshot().stage,"planned");
 assert.throws(()=>c.observe(input),/PH_TAX_EXPERIMENT_STATE_INVALID/);
 const bound=c.bind(input);
 assert.equal(bound.stage,"bound");assert.match(bound.manifestDigest,/^[a-f0-9]{64}$/);
 assert.throws(()=>c.bind(input),/PH_TAX_EXPERIMENT_STATE_INVALID/);
 const result=c.observe(input);
 assert.equal(result.snapshot.stage,"matched");assert.deepEqual(result.evidence,observation);
 assert.deepEqual(result.snapshot.records.map(r=>r.sequence),[1,2,3]);
 assert.equal(result.snapshot.providerExecutionAuthorized,false);
 assert.throws(()=>c.observe(input),/PH_TAX_EXPERIMENT_STATE_INVALID/);
 assert.throws(()=>c.stop(),/PH_TAX_EXPERIMENT_STATE_INVALID/);
});
test("PAY-07 offline experiment snapshots cannot mutate original quote, digest or transition history",()=>{
 const {amounts,calculator,input}=stripeTaxShapeFixture();
 const c=createOfflineTaxExperiment(input.experimentId,amounts,calculator);
 const original=structuredClone(amounts);
 amounts.lines[0].label="mutated";
 calculator.taxCents=0;
 const bound=c.bind(input),expected=fictionalTaxManifestDigest(original,input);
 assert.equal(bound.manifestDigest,expected);
 bound.records[0].code="forged";bound.plan.lines[0].taxCents=0;bound.manifestDigest="0".repeat(64);
 assert.equal(c.snapshot().records[0].code,"fixture_plan_ready");
 assert.equal(c.snapshot().manifestDigest,expected);
 assert.equal(c.observe(input).snapshot.stage,"matched");
});
test("PAY-07 offline experiment stops on invalid bindings, mismatched evidence or operator cancellation",()=>{
 const {amounts,calculator,input}=stripeTaxShapeFixture();
 const start=()=>createOfflineTaxExperiment(input.experimentId,amounts,calculator);
 const bad=start();assert.throws(()=>bad.bind({...input,experimentId:"55555555-5555-4555-8555-555555555556"}),/PH_TAX_EXPERIMENT_STATE_INVALID/);
 assert.equal(bad.snapshot().stage,"stopped");assert.throws(()=>bad.bind(input),/PH_TAX_EXPERIMENT_STATE_INVALID/);
 const mismatch=start();mismatch.bind(input);const modified=structuredClone(input);modified.page.has_more=true;
 const result=mismatch.observe(modified);assert.equal(result.snapshot.stage,"stopped");assert.equal(result.evidence,null);
 assert.throws(()=>mismatch.observe(input),/PH_TAX_EXPERIMENT_STATE_INVALID/);
 const stopped=start();assert.equal(stopped.stop().stage,"stopped");assert.throws(()=>stopped.bind(input),/PH_TAX_EXPERIMENT_STATE_INVALID/);
});

import {appendOfflineTaxJournal,readOfflineTaxJournal} from "../lib/menu-v2-tax-evidence-journal.ts";
import {mkdtempSync,rmSync,writeFileSync,unlinkSync,chmodSync} from "node:fs";
import {tmpdir} from "node:os";
import {join as journalJoin} from "node:path";
const journalId="55555555-5555-4555-8555-555555555555",planHash="a".repeat(64),manifestHash="b".repeat(64);
const journalPlan={stage:"planned",planDigest:planHash,manifestDigest:null};
const journalBound={stage:"bound",planDigest:planHash,manifestDigest:manifestHash};
test("PAY-07 local journal retains anchored lifecycle across independent reads and refuses stale writers",{skip:process.platform==="win32"},()=>{
 const root=mkdtempSync(journalJoin(tmpdir(),"ph-tax-journal-"));
 try{
  const planned=appendOfflineTaxJournal(root,journalId,null,journalPlan);
  const bound=appendOfflineTaxJournal(root,journalId,planned.digest,journalBound);
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,planned.digest,journalBound),/PH_TAX_JOURNAL_INVALID/);
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,bound.digest,{...journalBound,stage:"matched"}),/PH_TAX_JOURNAL_INVALID/);
  const matched=appendOfflineTaxJournal(root,journalId,bound.digest,{...journalBound,stage:"matched",evidenceDigest:"d".repeat(64)});
  assert.deepEqual(readOfflineTaxJournal(root,journalId,matched.digest).map(e=>e.stage),["planned","bound","matched"]);
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,matched.digest,{...journalBound,stage:"stopped"}),/PH_TAX_JOURNAL_INVALID/);
  unlinkSync(journalJoin(root,journalId+".3.json"));
  assert.throws(()=>readOfflineTaxJournal(root,journalId,matched.digest),/PH_TAX_JOURNAL_INVALID/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("PAY-07 local journal rejects modified or incomplete records and invalid transitions",{skip:process.platform==="win32"},()=>{
 const root=mkdtempSync(journalJoin(tmpdir(),"ph-tax-journal-"));
 try{
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,null,journalBound),/PH_TAX_JOURNAL_INVALID/);
  const planned=appendOfflineTaxJournal(root,journalId,null,journalPlan);
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,planned.digest,{...journalBound,planDigest:"c".repeat(64)}),/PH_TAX_JOURNAL_INVALID/);
  const path=journalJoin(root,journalId+".1.json");
  writeFileSync(path,JSON.stringify({...planned,planDigest:"c".repeat(64)}));
  assert.throws(()=>readOfflineTaxJournal(root,journalId,planned.digest),/PH_TAX_JOURNAL_INVALID/);
  writeFileSync(path,"{");
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,planned.digest,journalBound));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("PAY-07 local journal rejects nonprivate directories and unsafe experiment identifiers",{skip:process.platform==="win32"},()=>{
 const root=mkdtempSync(journalJoin(tmpdir(),"ph-tax-journal-"));
 try{
  assert.throws(()=>appendOfflineTaxJournal(root,"../escape",null,journalPlan),/PH_TAX_JOURNAL_INVALID/);
  chmodSync(root,0o755);
  assert.throws(()=>appendOfflineTaxJournal(root,journalId,null,journalPlan),/PH_TAX_JOURNAL_INVALID/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

import {verifyFictionalManualRateEvidence} from "../lib/menu-v2-tax-manual-rate-evidence.ts";
function manualRateFixture(){
 const {amounts,calculator,input}=stripeTaxShapeFixture(),digest=fictionalTaxManifestDigest(amounts,input),rateId="txr_FictionalFixture";
 const rate={object:"tax_rate",id:rateId,active:true,livemode:false,inclusive:false,percentage:amounts.policy.rateBasisPoints/100,metadata:{environment:"fictional_tax_parity",experiment_id:input.experimentId}};
 const assignments=amounts.lines.filter(l=>l.cents>0).map(l=>({reference:l.id,rateIds:l.taxable?[rateId]:[]}));
 return {amounts,calculator,input,digest,rateId,rate,assignments};
}
test("PAY-07 fictional manual rate evidence binds exact rate and every positive charge assignment",()=>{
 const {amounts,calculator,input,digest,rateId,rate,assignments}=manualRateFixture();
 const result=verifyFictionalManualRateEvidence(amounts,calculator,input,digest,rateId,rate,[...assignments].reverse());
 assert.equal(result.parity.matched,true);assert.equal(result.rateBasisPoints,amounts.policy.rateBasisPoints);
 assert.equal(result.assignmentEvidence,"fictional_normalized_only");assert.equal(result.providerExecutionAuthorized,false);
});
test("PAY-07 equal tax amounts cannot excuse missing or substituted rate identity and assignments",()=>{
 const {amounts,calculator,input,digest,rateId,rate,assignments}=manualRateFixture();
 const check=(r,a)=>verifyFictionalManualRateEvidence(amounts,calculator,input,digest,rateId,r,a);
 for(const bad of [{...rate,id:"txr_Other"},{...rate,active:false},{...rate,livemode:true},{...rate,inclusive:true},{...rate,percentage:rate.percentage+0.01},{...rate,rate_type:"percentage"},{...rate,flat_amount:{amount:1}},{...rate,metadata:{...rate.metadata,experiment_id:"other"}}])assert.throws(()=>check(bad,assignments),/PH_TAX_RATE_EVIDENCE_INVALID/);
 for(const mutate of [a=>a.pop(),a=>{a[1].reference=a[0].reference;},a=>{a.find(l=>l.rateIds.length).rateIds=["txr_Other"];},a=>{a.find(l=>!l.rateIds.length).rateIds=[rateId];},a=>{a.find(l=>l.rateIds.length).rateIds=[];}]){const bad=structuredClone(assignments);mutate(bad);assert.throws(()=>check(rate,bad),/PH_TAX_RATE_EVIDENCE_INVALID/);}
});

import {readTaxSandboxEvidence} from "../lib/menu-v2-tax-sandbox-read.ts";
function taxReadFixture(){
 const {input,amounts}=stripeTaxShapeFixture(),rateId="txr_FictionalFixture",target={experimentId:input.experimentId,sessionId:input.sessionId,rateId};
 const account={object:"account",id:"acct_1UjDXh6fw1yRX0kQ",email:"private@example.invalid"};
 const session={...input.session,url:"https://checkout.stripe.com/private",client_secret:"private",customer_email:"private@example.invalid"};
 const rate={object:"tax_rate",id:rateId,active:true,livemode:false,inclusive:false,percentage:amounts.policy.rateBasisPoints/100,metadata:{environment:"fictional_tax_parity",experiment_id:target.experimentId}};
 const page={...input.page,data:input.page.data.map((row,i)=>({...row,description:"private",taxes:row.amount_tax?[{amount:row.amount_tax,rate:{object:"tax_rate",id:rateId,livemode:false}}]:[],price:{...row.price,metadata:{private:"hidden"}},metadata:{private:String(i)}}))};
 return {target,bodies:[account,session,rate,page]};
}
test("PAY-07 dedicated sandbox reader makes exactly four pinned GETs and strips private fields",async()=>{
 const {target,bodies}=taxReadFixture(),calls=[];
 const result=await readTaxSandboxEvidence("rk_test_Fictional",target,async(url,init)=>{
  calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"error");assert.equal(init.headers["Stripe-Version"],"2026-11-18.endive");
  assert.equal(init.body,undefined);assert.ok(init.signal);assert.ok(url.startsWith("https://api.stripe.com/v1/"));
  return Response.json(bodies[calls.length-1],{headers:{"stripe-version":"2026-11-18.endive","request-id":"req_Fixture"+calls.length}});
 });
 assert.deepEqual(calls,["https://api.stripe.com/v1/account","https://api.stripe.com/v1/checkout/sessions/"+target.sessionId+"?expand%5B%5D=total_details.breakdown","https://api.stripe.com/v1/tax_rates/"+target.rateId,"https://api.stripe.com/v1/checkout/sessions/"+target.sessionId+"/line_items?limit=100&expand%5B%5D=data.taxes.rate"]);
 assert.equal(result.requests.length,4);assert.equal(result.providerExecutionAuthorized,false);assert.equal(result.page.has_more,false);
 assert.equal(JSON.stringify(result).includes("private"),false);
});
test("PAY-07 dedicated reader stops before further requests on unsafe account, version or session scope",async()=>{
 const {target,bodies}=taxReadFixture();
 for(const [mutate,version,count] of [[b=>{b[0].id="acct_Other";},"2026-11-18.endive",1],[()=>{},"wrong",1],[b=>{b[1].status="complete";},"2026-11-18.endive",2],[b=>{b[1].metadata.reservation_id="other";},"2026-11-18.endive",2],[b=>{b[2].livemode=true;},"2026-11-18.endive",3]]){
  const bad=structuredClone(bodies);mutate(bad);let calls=0;
  await assert.rejects(()=>readTaxSandboxEvidence("sk_test_Fictional",target,async()=>Response.json(bad[calls++],{headers:{"stripe-version":version,"request-id":"req_Fixture"}})),/PH_TAX_SANDBOX_READ_INVALID/);
  assert.equal(calls,count);
 }
 let calls=0;await assert.rejects(()=>readTaxSandboxEvidence("sk_live_Fictional",target,async()=>{calls++;throw Error("unexpected");}),/PH_TAX_SANDBOX_READ_INVALID/);assert.equal(calls,0);
});
test("PAY-07 dedicated reader rejects missing expanded rates, partial lists and oversized responses",async()=>{
 const {target,bodies}=taxReadFixture();
 for(const mutate of [b=>{delete b[3].data[0].taxes;},b=>{b[3].has_more=true;},b=>{b[3].data.find(l=>l.taxes.length).taxes[0].rate.id="txr_Other";}]){
  const bad=structuredClone(bodies);mutate(bad);let i=0;
  await assert.rejects(()=>readTaxSandboxEvidence("sk_test_Fictional",target,async()=>Response.json(bad[i++],{headers:{"stripe-version":"2026-11-18.endive","request-id":"req_Fixture"}})),/PH_TAX_SANDBOX_READ_INVALID/);
  assert.equal(i,4);
 }
 let i=0;await assert.rejects(()=>readTaxSandboxEvidence("sk_test_Fictional",target,async()=>{i++;return new Response("x".repeat(513*1024),{headers:{"content-type":"application/json","stripe-version":"2026-11-18.endive","request-id":"req_Fixture"}});}),/PH_TAX_SANDBOX_READ_INVALID/);assert.equal(i,1);
});

import {integrateOfflineTaxEvidence} from "../lib/menu-v2-tax-integrated-evidence.ts";
async function integratedTaxFixture(){
 const {target,bodies}=taxReadFixture(),{amounts,calculator,input}=stripeTaxShapeFixture();let i=0;
 const read=await readTaxSandboxEvidence("rk_test_Fictional",target,async()=>Response.json(bodies[i++],{headers:{"stripe-version":"2026-11-18.endive","request-id":"req_Integration"+i}}));
 const identity={experimentId:input.experimentId,sessionId:input.sessionId,bindings:input.bindings};
 return {amounts,calculator,identity,digest:fictionalTaxManifestDigest(amounts,identity),rateId:target.rateId,read};
}
test("PAY-07 integrated offline evidence binds expanded rate facts to original manifest and sanitized digest",async()=>{
 const {amounts,calculator,identity,digest,rateId,read}=await integratedTaxFixture();
 const result=integrateOfflineTaxEvidence(amounts,calculator,identity,digest,rateId,read);
 assert.match(result.evidenceDigest,/^[a-f0-9]{64}$/);
 assert.equal(result.report.manifestDigest,digest);assert.equal(result.report.providerExecutionAuthorized,false);
 assert.equal(result.report.totals.totalCents,amounts.totalCents);assert.equal(result.report.requests.length,4);
 assert.equal(result.report.lines.length,identity.bindings.length);
 assert.equal(JSON.stringify(result).includes("private"),false);
 const reordered={...read,page:{...read.page,data:[...read.page.data].reverse()}};
 assert.equal(integrateOfflineTaxEvidence(amounts,calculator,identity,digest,rateId,reordered).evidenceDigest,result.evidenceDigest);
});
test("PAY-07 integrated evidence rejects missing rate facts, amounts and provenance labels even with matching totals",async()=>{
 const {amounts,calculator,identity,digest,rateId,read}=await integratedTaxFixture();
 for(const mutate of [r=>{r.requests[1].requestId=r.requests[0].requestId;},r=>{r.apiVersion="wrong";},r=>{r.page.data.find(l=>l.taxes.length).taxes[0].amount++;},r=>{r.page.data.find(l=>l.taxes.length).taxes=[];},r=>{r.page.data.find(l=>!l.taxes.length).taxes=[{amount:0,rate:{id:rateId,object:"tax_rate",livemode:false}}];}]){
  const bad=structuredClone(read);mutate(bad);
  assert.throws(()=>integrateOfflineTaxEvidence(amounts,calculator,identity,digest,rateId,bad),/PH_TAX_INTEGRATED_EVIDENCE_INVALID/);
 }
 assert.throws(()=>integrateOfflineTaxEvidence(amounts,calculator,identity,"0".repeat(64),rateId,read),/PH_TAX_INTEGRATED_EVIDENCE_INVALID/);
 assert.throws(()=>integrateOfflineTaxEvidence(amounts,{...calculator,taxCents:0},identity,digest,rateId,read),/PH_TAX_INTEGRATED_EVIDENCE_INVALID/);
});

test("PAY-07 projected line tax values remain explicit and malformed values cannot pass integration",async()=>{
 const {target,bodies}=taxReadFixture(),{amounts,calculator,input}=stripeTaxShapeFixture();
 bodies[3].data[0].amount_tax={invalid:true};
 let i=0;const read=await readTaxSandboxEvidence("rk_test_Fictional",target,async()=>Response.json(bodies[i++],{headers:{"stripe-version":"2026-11-18.endive","request-id":"req_Projection"+i}}));
 assert.equal(Object.hasOwn(read.page.data[0],"amount_tax"),true);
 assert.equal(read.page.data[0].amount_tax,undefined);
 const identity={experimentId:input.experimentId,sessionId:input.sessionId,bindings:input.bindings};
 assert.throws(()=>integrateOfflineTaxEvidence(amounts,calculator,identity,fictionalTaxManifestDigest(amounts,identity),target.rateId,read),/PH_TAX_INTEGRATED_EVIDENCE_INVALID/);
});

import {retainOfflineTaxEvidence,readRetainedOfflineTaxEvidence} from "../lib/menu-v2-tax-evidence-retention.ts";
function bindRetentionFixture(root,fixture){
 const id=fixture.identity.experimentId;
 const planned=appendOfflineTaxJournal(root,id,null,journalPlan);
 return appendOfflineTaxJournal(root,id,planned.digest,{stage:"bound",planDigest:planHash,manifestDigest:fixture.digest});
}
test("PAY-07 retained evidence payload is bound to the journal head and independently readable",{skip:process.platform==="win32"},async()=>{
 const fixture=await integratedTaxFixture(),{amounts,calculator,identity,digest,rateId,read}=fixture;
 const root=mkdtempSync(journalJoin(tmpdir(),"ph-tax-retain-"));
 try{
  const bound=bindRetentionFixture(root,fixture);
  const result=retainOfflineTaxEvidence(root,bound.digest,amounts,calculator,identity,digest,rateId,read);
  const recovered=readRetainedOfflineTaxEvidence(root,identity.experimentId,result.journalHead);
  assert.equal(recovered.evidenceDigest,result.evidenceDigest);
  assert.deepEqual(recovered.report,integrateOfflineTaxEvidence(amounts,calculator,identity,digest,rateId,read).report);
  assert.equal(readOfflineTaxJournal(root,identity.experimentId,result.journalHead).at(-1).evidenceDigest,result.evidenceDigest);
  assert.throws(()=>retainOfflineTaxEvidence(root,bound.digest,amounts,calculator,identity,digest,rateId,read));
  const path=journalJoin(root,"evidence-"+identity.experimentId+".json"),original=readFixtureSource(path);
  writeFileSync(path,Buffer.concat([original,Buffer.from(" ")]));
  assert.throws(()=>readRetainedOfflineTaxEvidence(root,identity.experimentId,result.journalHead),/PH_TAX_EVIDENCE_RETENTION_INVALID/);
  unlinkSync(path);
  assert.throws(()=>readRetainedOfflineTaxEvidence(root,identity.experimentId,result.journalHead));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("PAY-07 retained evidence fails closed on unverified data or orphan payload and never overwrites",{skip:process.platform==="win32"},async()=>{
 const fixture=await integratedTaxFixture(),{amounts,calculator,identity,digest,rateId,read}=fixture;
 const root=mkdtempSync(journalJoin(tmpdir(),"ph-tax-retain-"));
 try{
  const bound=bindRetentionFixture(root,fixture);
  const path=journalJoin(root,"evidence-"+identity.experimentId+".json");
  assert.throws(()=>retainOfflineTaxEvidence(root,bound.digest,amounts,calculator,identity,"0".repeat(64),rateId,read));
  assert.throws(()=>retainOfflineTaxEvidence(root,bound.digest,amounts,{...calculator,taxCents:0},identity,digest,rateId,read));
  assert.equal(brandAssetExists(path),false);
  writeFileSync(path,"partial",{mode:0o600});
  assert.throws(()=>retainOfflineTaxEvidence(root,bound.digest,amounts,calculator,identity,digest,rateId,read));
  assert.equal(readFixtureSource(path,"utf8"),"partial");
  assert.equal(readOfflineTaxJournal(root,identity.experimentId,bound.digest).at(-1).stage,"bound");
  assert.throws(()=>readRetainedOfflineTaxEvidence(root,identity.experimentId,bound.digest),/PH_TAX_EVIDENCE_RETENTION_INVALID/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

import {probeExistingSandboxTaxRead} from "../scripts/tax-sandbox-compatibility-probe.mjs";
function existingTaxProbeFixture(){
 const id="cs_test_ExistingFixture";
 return {id,bodies:[{object:"account",id:"acct_1UjDXh6fw1yRX0kQ",email:"private@example.invalid"},{object:"checkout.session",id,livemode:false,mode:"payment",status:"expired",payment_status:"unpaid",currency:"usd",metadata:{environment:"pothead-v2-customer-test"},automatic_tax:{enabled:false},amount_subtotal:1399,amount_total:1399,total_details:{amount_tax:0,amount_discount:0,amount_shipping:0,breakdown:{taxes:[]}},url:"private"},{object:"list",url:"/v1/checkout/sessions/"+id+"/line_items",has_more:false,data:[{object:"item",id:"li_Fixture",currency:"usd",quantity:1,amount_subtotal:1399,amount_total:1399,amount_tax:0,amount_discount:0,taxes:[],price:{livemode:false,unit_amount:1399}}]}]};
}
test("PAY-07 compatibility probe verifies existing zero-tax evidence without provider writes",async()=>{
 const {id,bodies}=existingTaxProbeFixture();let i=0;
 const result=await probeExistingSandboxTaxRead("rk_test_Fictional",id,async(url,init)=>{
  assert.equal(init.method,"GET");assert.equal(init.redirect,"error");assert.equal(init.headers["Stripe-Version"],"2026-11-18.endive");assert.equal(init.body,undefined);assert.ok(url.startsWith("https://api.stripe.com/v1/"));
  return Response.json(bodies[i++],{headers:{"stripe-version":"2026-11-18.endive","request-id":"req_Probe"+i}});
 });
 assert.equal(i,3);assert.equal(result.totalCents,1399);assert.equal(result.nonzeroTaxVerified,false);assert.equal(result.providerExecutionAuthorized,false);assert.equal(JSON.stringify(result).includes("private"),false);
});
test("PAY-07 compatibility probe fails closed without exact version or expired zero-tax scope",async()=>{
 const {id,bodies}=existingTaxProbeFixture();let calls=0;
 await assert.rejects(()=>probeExistingSandboxTaxRead("sk_test_Fictional",id,async()=>{calls++;throw Error("unexpected");}),/PH_TAX_PROBE_INPUT/);assert.equal(calls,0);
 await assert.rejects(()=>probeExistingSandboxTaxRead("rk_test_Fictional",id,async()=>{calls++;return Response.json(bodies[0]);}),/PH_TAX_PROBE_VERSION_UNVERIFIED/);assert.equal(calls,1);
 for(const [mutate,code,count] of [[b=>{b[0].id="acct_Other";},"ACCOUNT",1],[b=>{b[1].status="open";},"SESSION",2],[b=>{b[2].has_more=true;},"LINES",3],[b=>{delete b[2].data[0].taxes;},"LINES",3]]){
  const bad=structuredClone(bodies);mutate(bad);let i=0;
  await assert.rejects(()=>probeExistingSandboxTaxRead("rk_test_Fictional",id,async()=>Response.json(bad[i++],{headers:{"stripe-version":"2026-11-18.endive","request-id":"req_Probe"+i}})),new RegExp("PH_TAX_PROBE_"+code));
  assert.equal(i,count);
 }
});

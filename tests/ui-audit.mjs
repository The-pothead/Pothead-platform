import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir,writeFile } from "node:fs/promises";
const origin="http://127.0.0.1:3211";
const drop="11111111-1111-4111-8111-111111111111",item="22222222-2222-4222-8222-222222222222",slot="33333333-3333-4333-8333-333333333333",order="44444444-4444-4444-8444-444444444444";
const starts="2027-01-09T23:00:00Z",ends="2027-01-09T23:20:00Z";
const catalog=[{id:drop,label:"Fictional UI audit drop",status:"published",capacity:10,remaining:8,items:[{id:item,name:"Fixture potato",price_cents:1400,remaining:8}],slots:[{id:slot,starts_at:starts,ends_at:ends,remaining:8}]}];
const orders=[{id:order,drop:catalog[0].label,status:"confirmed",quantity:1,subtotal_cents:1400,pickup:starts,items:[{name:"Fixture potato",quantity:1}],requirements:[]},{id:"55555555-5555-4555-8555-555555555555",drop:catalog[0].label,status:"ready",quantity:1,subtotal_cents:1400,pickup:starts,items:[{name:"Fixture potato",quantity:1}],requirements:[]}];
const receipt={orderId:order,status:"confirmed",quantity:1,subtotalCents:1400,drop:catalog[0].label,pickupStartsAt:starts,pickupEndsAt:ends,lines:[{name:"Fixture potato",quantity:1,unitCents:1400}]};
await mkdir("ui-audit-results",{recursive:true});
const browser=await chromium.launch({headless:true});
const failures=[];
// Independent lab measurements: same-origin local production build, synthetic data, not field Web Vitals.
const lab=[];
for(const width of [390,1280]){
 const ctx=await browser.newContext({viewport:{width,height:850},reducedMotion:"reduce",serviceWorkers:"block"});
 const tab=await ctx.newPage();
 try{
  await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await tab.addInitScript(()=>{window.__phLab={lcp:null,cls:0};try{new PerformanceObserver(list=>{for(const e of list.getEntries())window.__phLab.lcp=Math.round(e.startTime);}).observe({type:"largest-contentful-paint",buffered:true});new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__phLab.cls+=e.value;}).observe({type:"layout-shift",buffered:true});}catch{}});
  const cdp=await ctx.newCDPSession(tab);await cdp.send("Network.enable");await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750});await cdp.send("Emulation.setCPUThrottlingRate",{rate:4});
  await tab.goto(origin+"/ui-audit-local?view=brand-home",{waitUntil:"load",timeout:45000});await tab.locator(".ph-featured-photo img").evaluate(async img=>{await img.decode();});await tab.evaluate(()=>document.fonts.ready);await tab.waitForTimeout(1200);
  const data=await tab.evaluate(()=>{const n=performance.getEntriesByType("navigation")[0];return {lcpMs:window.__phLab.lcp,layoutShiftSum:Number(window.__phLab.cls.toFixed(4)),domContentLoadedMs:Math.round(n.domContentLoadedEventEnd),loadMs:Math.round(n.loadEventEnd),resourceTransferBytes:performance.getEntriesByType("resource").reduce((sum,e)=>sum+e.transferSize,0),heroImage:performance.getEntriesByType("resource").filter(e=>e.name.includes("pot-of-gold.webp")).map(e=>({bytes:e.transferSize,decodedBytes:e.decodedBodySize}))};});
  lab.push({width,profile:"150ms latency / 1.6Mbps down / 0.75Mbps up / 4x CPU",...data});console.log("H3 LAB",JSON.stringify(lab.at(-1)));
 }catch(e){lab.push({width,error:String(e)});console.error("H3 LAB unavailable",width,String(e));}finally{await ctx.close();}
}
await writeFile("ui-audit-results/h3-performance.json",JSON.stringify(lab,null,2));
for(const width of [320,390,768,1280]){
 const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:"block"});
 const page=await context.newPage();page.setDefaultTimeout(12000);let reservation=false,price=1400;let v2Payment="reserved",v2Tracking="confirmed",v2Refund="none",v2Receipt=false,v2TrackingUnavailable=false,slowReceiptRead=false;let brandRecords=[];let recoveryHealthMode="healthy";let paymentStatusReads=0;const unexpected=[];let menuRevision=1;let labRecord=null;let dropSnapshot=null;let quoteCalls=0;let menuPayload={label:"The Classic",priceCents:999,enabled:true,description:"",allergens:"",slots:{butter:8,bacon:16}};
 page.on("pageerror",e=>unexpected.push(String(e)));
 await context.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==origin){unexpected.push("External request blocked: "+u.origin);return route.abort();}
  if(!u.pathname.startsWith("/api/"))return route.continue();
  const reply=body=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body)});
  const body=req.postDataJSON?.()??{};
  if(u.pathname==="/api/owner/menu-v2/exceptions"&&body.action==="health"){
   assert.deepEqual(body,{action:"health"});
   if(recoveryHealthMode==="unavailable")return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({ok:false})});
   const warning=recoveryHealthMode==="warning";
   return reply({ok:true,result:{previewOnly:true,checkedAt:starts,queued:warning?3:0,due:warning?2:0,running:warning?1:0,expiredLeases:warning?1:0,review:warning?1:0,retrying:warning?2:0,oldestDueSeconds:warning?240:0,scheduler:warning?"stale":"recent",lastSchedulerSuccess:starts,recoveryEnabled:true}});
  }
  if(u.pathname==="/api/owner/menu-v2/exceptions"&&body.action==="list")return reply({ok:true,result:{previewOnly:true,offset:body.offset,total:2,reviewCount:1,recoveryEnabled:false,items:[]}});
  if(u.pathname==="/api/owner/brand"){if(body.action==="read")return reply({ok:true,result:{previewOnly:true,records:brandRecords}});assert.equal(body.action,"save");assert.ok(["profile","promotion"].includes(body.kind));const previous=brandRecords.find(r=>r.kind===body.kind&&r.key===body.key);assert.equal(body.expected,previous?.revision??0);if(body.kind==="profile")assert.equal(body.key,"bud");else if(body.key==="bud-welcome"){assert.equal(body.payload.character,"bud");assert.equal(body.payload.placement,"homepage");}else{assert.match(body.key,/^classified-something-is-brewing-[a-f0-9]{8}$/);assert.equal(body.payload.character,"spudnik");assert.equal(body.payload.placement,"secret_stash");}const row={kind:body.kind,key:body.key,revision:body.expected+1,status:body.status,payload:body.payload,starts_at:body.starts,ends_at:body.ends,drop_id:body.drop,display_order:body.order};brandRecords=[...brandRecords.filter(r=>r.kind!==row.kind||r.key!==row.key),row];return reply({ok:true,result:row});}
  if(u.pathname==="/api/customer/v2/checkout"&&body.action==="current")return reply({ok:true,previewOnly:true,result:{id:order,dropId:drop,slotId:slot,state:"held",subtotalCents:999,revision:1}});
  if(u.pathname==="/api/customer/v2/payment"&&body.action==="status"){paymentStatusReads++;assert.equal(body.id,order);return reply({ok:true,previewOnly:true,result:{id:order,state:v2Payment,subtotalCents:999,expiresAt:null}});}
  if(u.pathname==="/api/customer/v2/pickup"&&body.action==="read")return reply({ok:true,previewOnly:true,result:{name:"Fictional Customer",phone:"9035550100",color:"White",make:"Ford",model:"F-150"}});
  const v2Record=()=>({id:order,dropId:drop,state:v2Tracking,refundState:v2Refund,pickupAt:starts,pickupEndsAt:ends,confirmedAt:starts,updatedAt:starts,subtotalCents:999,taxCents:0,totalCents:999,lines:[{id:"line1",label:"The Classic",cents:999}],previewOnly:true});
  if(u.pathname==="/api/customer/v2/tracking"){assert.equal(body.id,order);if(v2TrackingUnavailable)return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({ok:false,code:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE"})});return reply({ok:true,previewOnly:true,result:v2Record()});}
  if(u.pathname==="/api/customer/v2/receipt"){
   if(body.action==="issue"){assert.equal(body.id,order);v2Receipt=true;return reply({ok:true,previewOnly:true,result:{receipt:v2Record(),expiresAt:1893456000}});}
   if(body.action==="read"&&slowReceiptRead){await new Promise(resolve=>setTimeout(resolve,850));}if(body.action==="reveal"&&v2Receipt)return reply({ok:true,previewOnly:true,result:{receipt:v2Record(),expiresAt:1893456000,code:order+"."+"a".repeat(64)}});
   if(body.action==="redeem"&&body.code===order+"."+"a".repeat(64)){v2Receipt=true;return reply({ok:true,previewOnly:true,result:{receipt:v2Record(),expiresAt:1893456000}});}
   if(body.action==="redeem")return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({ok:false,code:"PH_V2_RECEIPT_UNAVAILABLE"})});
   if(body.action==="read"&&v2Receipt)return reply({ok:true,previewOnly:true,result:{receipt:v2Record(),expiresAt:1893456000}});
   if(body.action==="read")return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({ok:false,code:"PH_V2_RECEIPT_UNAVAILABLE"})});
  }
  if(u.pathname==="/api/guest/session")return reply({ok:true,sessionTag:"a".repeat(64),result:{drops:catalog.map(d=>({...d,items:d.items.map(i=>({...i,price_cents:price}))})),reservationId:reservation?order:null}});
  if(u.pathname==="/api/guest/history")return reply({ok:true,receipts:reservation?[receipt]:[]});
  if(u.pathname==="/api/guest/paid"&&body.action==="status")return reply({ok:true,result:{state:"converted",receipt}});
  if(u.pathname==="/api/guest/vehicle"&&body.action==="status")return reply({ok:true,result:{revision:0,vehicle:{vehicleMake:"Ford",vehicleModel:"F-150",vehicleColor:"White"}}});
  if(u.pathname==="/api/owner/menu-v2/quote"){
   assert.equal(body.dropId,drop);assert.equal(body.version,drop+":1");assert.deepEqual(Object.keys(body).sort(),["dropId","extras","potatoes","version"]);
   assert.equal(body.potatoes.length,1);assert.equal(body.potatoes[0].recipeKey,"classic");quoteCalls++;
   const version=drop+":1",subtotalCents=999;
   if(quoteCalls===2)return route.fulfill({status:409,contentType:"application/json",body:JSON.stringify({ok:false,code:"PH_STALE_MENU_V2"})});
   return reply({ok:true,version,previewOnly:true,quote:{subtotalCents},kitchen:{version,previewOnly:true,subtotalCents,jumboPotatoes:1,separateContainers:0,tickets:[{number:1,label:"The Classic",ingredients:[{key:"butter",label:"Regular butter",sixteenths:16,placement:"potato"}],modifiers:[],notes:"",combo:null}],prepared:[{key:"butter",label:"Regular butter",totalSixteenths:16,onPotatoSixteenths:16,containerSixteenths:0,sideSixteenths:0}],sides:[],drinks:[],dessert:null}});
  }
  if(u.pathname==="/api/owner/demo"&&req.method()==="GET")return reply({ok:true,drops:catalog,orders});
  if(u.pathname==="/api/owner/demo"&&body.action==="menu_v2")return reply({ok:true,result:{records:[{kind:"recipe",key:"classic",revision:menuRevision,payload:menuPayload},...(labRecord?[labRecord]:[]),{kind:"topping",key:"butter",revision:1,payload:{label:"Regular butter",enabled:true}},{kind:"topping",key:"bacon",revision:1,payload:{label:"Bacon",enabled:true}}],drops:[{id:drop,label:"Fixture draft drop"}]}});
  if(u.pathname==="/api/owner/demo"&&body.action==="save_menu_v2"){
   assert.equal(body.kind,"recipe");if(body.key==="experiment_81"){assert.equal(body.expected,labRecord?.revision??0);assert.equal(body.payload.experimentNumber,81);assert.equal(body.payload.label,"Fictional experiment 81");assert.equal(body.payload.enabled,!!labRecord);labRecord={kind:"recipe",key:body.key,revision:body.expected+1,payload:body.payload};return reply({ok:true,result:labRecord});}assert.equal(body.key,"classic");assert.equal(body.expected,menuRevision);assert.equal(body.payload.priceCents,1099);
   menuRevision++;menuPayload=body.payload;return reply({ok:true,result:{kind:"recipe",key:"classic",revision:menuRevision,payload:menuPayload}});
  }
  if(u.pathname==="/api/owner/demo"&&body.action==="menu_v2_drop"){assert.equal(body.drop,drop);return reply({ok:true,result:{drop:{id:drop,label:"Fixture draft drop",status:"draft",capacity:25},catalog:{"recipe:classic":{revision:menuRevision,payload:menuPayload},...(labRecord?{"recipe:experiment_81":{revision:labRecord.revision,payload:labRecord.payload}}:{}),"topping:butter":{revision:1,payload:{label:"Regular butter",enabled:true}},"topping:bacon":{revision:1,payload:{label:"Bacon",enabled:true}}},dessert:null,saved:dropSnapshot}});}
  if(u.pathname==="/api/owner/demo"&&body.action==="save_menu_v2_drop"){assert.equal(body.expected,0);assert.deepEqual(body.selection.recipes,{classic:4});assert.deepEqual(body.selection.omissions,{classic:["bacon"]});assert.deepEqual(body.selection.toppings,["butter"]);assert.equal(body.versions["recipe:classic"],2);dropSnapshot={revision:1,selection:body.selection,catalog:{"recipe:classic":{revision:2,payload:menuPayload}},dessert:null,saved_at:starts};return reply({ok:true,result:dropSnapshot});}
  if(u.pathname==="/api/owner/demo"&&body.action==="stock")return reply({ok:true,result:{enabled:false,legacy_allocations:0,items:[{id:item,name:"Fixture potatoes",sku:"TEST",kind:"ingredient",unit:"g",on_hand:1000,reserved:100,available:900,purchase_cents:100}],movements:[]}});
  if(u.pathname==="/api/owner/demo"&&body.action==="kitchen")return reply({ok:true,result:{counts:[{status:"confirmed",orders:1,potatoes:1}],production:[],requirements:[],slots:[],queue_total:1,queue:[{id:order,mode:"stripe_test",status:"confirmed",quantity:1,starts_at:starts,ends_at:ends,items:orders[0].items,pickup_contact:{first_name:"Fictional",last_name:"Customer",phone:"+19035550100",vehicle_make:"Ford",vehicle_model:"F-150",vehicle_color:"White",vehicle_revision:0}}]}});
  if(u.pathname==="/api/owner/demo"&&body.action==="menu_v2_customer_finance")return reply({ok:true,result:{previewOnly:true,scope:"customer_test",drop,offset:body.offset,currency:"usd",paidOrders:1,potatoes:1,subtotalCents:999,taxCents:82,totalCents:1081,refundedCents:1081,netCollectedCents:0,categories:[{kind:"potato",cents:999,charge_lines:1}],receipts:[{id:order,revision:1,confirmed_at:starts,pickup_at:starts,potatoes:1,subtotal_cents:999,tax_cents:82,total_cents:1081,refund_state:"succeeded",refunded_cents:1081}]}});
  if(u.pathname==="/api/owner/demo"&&body.action==="finance")return reply({ok:true,result:{sales:{booked_cents:1400,collected_cents:0,cancelled_cents:0,potatoes:1,collected_potatoes:0},costs:{missing_lines:0,estimated_booked_cost_cents:400,estimated_collected_cost_cents:0},expense_cents:0,expense_count:0,estimated_booked_contribution_cents:1000,purchase_spend_all_drops_cents:100,menu:[],expenses:[]}});
  if(u.pathname==="/api/owner/demo"&&body.action==="payments")return reply({ok:true,result:{approval_enabled:false,summary:{held:0,held_potatoes:0,held_cents:0,paid_cents:1400,refunded_cents:0,outstanding_refund_cents:0,review_jobs:0,refund_reviews:0},hold_count:0,paid_count:1,refund_count:0,job_count:0,observation_count:0,unknown_hold_review_count:0,holds:[],paid:[{hold_id:order,order_id:order,status:"confirmed",quantity_potatoes:1,subtotal_cents:1400,refunded:0,outstanding:0,refundable_cents:1400,blocked:false}],refunds:[],review_jobs:[],refund_reviews:[],external_reviews:{review_count:0,reviews:[]}}});
  if(u.pathname==="/api/owner/demo"&&body.action==="notifications")return reply({ok:true,result:{total:0,counts:{},rows:[]}});
  unexpected.push("Unexpected API request: "+u.pathname+" "+(body.action??req.method()));return route.fulfill({status:403,body:"{}"});
 });
 const visible=async locator=>locator.waitFor({state:"visible",timeout:15000});
 const checkWidth=async label=>{const size=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));assert.ok(size.scroll<=size.client+2,label+": "+JSON.stringify(size));};
 try{
  await page.goto(origin+"/menu");
  await page.keyboard.press("Tab");await visible(page.getByRole("link",{name:"Skip to menu",exact:true}));await page.keyboard.press("Enter");await page.waitForURL(url=>url.hash==="#menu-content");assert.equal(await page.evaluate(()=>document.activeElement?.id),"menu-content");
  const sharedNav=()=>page.getByRole("navigation",{name:width<=850?"Mobile storefront navigation":"Storefront navigation",exact:true});
  const navLabels=["Home","Menu","Drops","Explore","My order"];const assertNav=async(active)=>{await visible(sharedNav());assert.deepEqual(await sharedNav().getByRole("link").allTextContents(),navLabels);await visible(sharedNav().getByRole("link",{name:active,exact:true}).and(sharedNav().locator("[aria-current=page]")));assert.equal(await sharedNav().locator("[aria-current=page]").count(),1);assert.equal(await sharedNav().locator("[aria-current=page]").innerText(),active);};
  await assertNav("Menu");
  await visible(page.getByRole("heading",{name:"Pick your potato."}));
  assert.equal(await page.locator(".ph-menu-card").count(),7);
  assert.equal(await page.locator(".ph-menu-card[data-photo=true]").count(),7);
  assert.equal(await page.locator(".ph-menu-product-photo[data-media-kind=actual]").count(),1);
  assert.equal(await page.locator(".ph-menu-product-photo[data-media-kind=ingredient]").count(),2);
  assert.equal(await page.locator(".ph-menu-product-photo[data-media-kind=representative]").count(),4);
  for(const img of await page.locator(".ph-menu-product-photo img").all()){await img.scrollIntoViewIfNeeded();await img.evaluate(async el=>{await el.decode();if(!el.naturalWidth)throw Error("Menu image failed");});}
  await page.evaluate(()=>window.scrollTo(0,0));
  const menuCategories=page.getByRole("navigation",{name:"Menu categories"});
  assert.equal(await menuCategories.getByRole("link",{name:"Signatures",exact:true}).getAttribute("href"),"#signature-menu-heading");
  assert.equal(await menuCategories.getByRole("link",{name:"Build your own",exact:true}).getAttribute("href"),"#build-menu-heading");
  assert.equal(await menuCategories.getByRole("link",{name:"Spud Lab",exact:true}).count(),0);
  assert.equal(await page.locator(".ph-menu-build-category .ph-menu-card").count(),1);

  await checkWidth("menu catalog");await page.screenshot({path:"ui-audit-results/menu-catalog-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"Customize The Classic",exact:true}).click();
  const ingredientThumbs=page.locator(".ph-customizer .ph-ingredient-thumb");
  assert.equal(await ingredientThumbs.count(),27);
  assert.equal(await ingredientThumbs.filter({has:page.locator("img")}).count(),27);
  assert.equal(await page.locator(".ph-customizer .ph-ingredient-thumb[data-has-photo=false]").count(),0);
  assert.equal(new Set(await ingredientThumbs.evaluateAll(nodes=>nodes.map(el=>el.getAttribute("data-ingredient")))).size,27);
  await ingredientThumbs.locator("img").evaluateAll(async images=>{for(const img of images)img.loading="eager";await Promise.all(images.map(async img=>{await img.decode();if(!img.naturalWidth)throw Error("Ingredient image failed");}));});
  await page.getByLabel("Butter choice",{exact:true}).selectOption("garlic_butter");
  assert.equal(await page.locator(".ph-ingredient-card .ph-ingredient-thumb[data-ingredient=garlic_butter]").count(),1);
  await page.getByLabel("Butter choice",{exact:true}).selectOption("butter");
  assert.equal(await page.locator(".ph-ingredient-card .ph-ingredient-thumb[data-ingredient=butter]").count(),1);
  const buildNav=page.getByRole("navigation",{name:"Customize sections"});
  assert.equal(await buildNav.getByRole("link",{name:"01 · Your build",exact:true}).getAttribute("href"),"#build-portions");
  assert.equal(await buildNav.getByRole("link",{name:"02 · Toppings",exact:true}).getAttribute("href"),"#build-toppings");
  assert.equal(await buildNav.getByRole("link",{name:"03 · Combo",exact:true}).getAttribute("href"),"#build-combo");
  assert.equal(await page.getByRole("progressbar",{name:"Paid toppings used"}).getAttribute("value"),"0");
  await page.getByRole("group",{name:"Bacon portion",exact:true}).getByRole("button",{name:/Extra/}).click();
  assert.equal(await page.getByRole("progressbar",{name:"Paid toppings used"}).getAttribute("value"),"1");
  assert.equal(await page.getByRole("group",{name:"Bacon portion",exact:true}).getByRole("button",{name:/Extra/}).getAttribute("aria-pressed"),"true");

  await page.locator(".ph-addon").filter({has:page.getByRole("button",{name:/^Ranch/})}).getByRole("button",{name:/^Ranch/}).click();
  assert.equal(await page.locator(".ph-addon[data-selected=true]").getByRole("button",{name:/^Ranch/}).getAttribute("aria-pressed"),"true");
  await page.locator(".ph-addon[data-selected=true]").getByRole("button",{name:"On the side +$0.50",exact:true}).click();
  await page.getByRole("radio",{name:/Homemade lemonade/}).check();
  await visible(page.getByRole("button",{name:"Add to bag · $18.48",exact:true}));
  assert.equal(await page.getByRole("progressbar",{name:"Paid toppings used"}).getAttribute("value"),"2");
  assert.equal(await page.getByRole("progressbar",{name:"Paid toppings used"}).getAttribute("max"),"5");
  await visible(page.getByText("3 remaining",{exact:true}));

  await checkWidth("menu customizer");
  if(width<=800){const action=await page.getByRole("button",{name:"Add to bag · $18.48",exact:true}).boundingBox();assert.ok(action&&action.y>=0&&action.y+action.height<=850&&action.height>=44);}
  await sharedNav().getByRole("link",{name:"Home",exact:true}).click();await visible(page.getByRole("alertdialog",{name:"Leave your current build?"}));await page.getByRole("button",{name:"Keep building",exact:true}).click();assert.equal(new URL(page.url()).pathname,"/menu");await assertNav("Menu");
  if(width<=850){const nav=await sharedNav().boundingBox(),summary=await page.locator(".ph-builder-summary").boundingBox();assert.ok(nav&&summary&&summary.y+summary.height<=nav.y+1,"Builder summary overlaps navigation");}
  await page.screenshot({path:"ui-audit-results/menu-customizer-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"Add to bag · $18.48",exact:true}).click();
  await page.getByRole("button",{name:"Add Mac and cheese",exact:true}).click();
  await page.getByRole("button",{name:"Add Bottled water",exact:true}).click();
  assert.match(await page.getByRole("complementary",{name:"Bag total"}).innerText(),/\$21\.97/);
  assert.equal(await page.getByRole("button",{name:"Checkout not enabled",exact:true}).isDisabled(),true);
  await visible(page.locator(".ph-bag-item-head"));await visible(page.getByText("YOUR CUSTOMIZATIONS",{exact:true}));await page.getByText("Full ingredient selection",{exact:true}).click();await visible(page.locator(".ph-bag-details[open]"));await checkWidth("menu review");await page.screenshot({path:"ui-audit-results/v2-bag-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"Edit",exact:true}).click();
  await page.getByRole("group",{name:"Bacon portion",exact:true}).getByRole("button",{name:"None",exact:true}).click();
  await page.getByRole("button",{name:"Save changes · $16.98",exact:true}).click();
  assert.match(await page.getByRole("complementary",{name:"Bag total"}).innerText(),/\$20\.47/);
  await page.getByRole("button",{name:"Remove",exact:true}).click();
  await visible(page.getByRole("heading",{name:"Pick your potato."}));
  await page.goto(origin+"/ui-audit-local?view=menu-v2");
  await page.getByRole("button",{name:"Customize The Classic",exact:true}).click();
  await page.getByRole("button",{name:"Add to bag · $9.99",exact:true}).click();
  await page.getByRole("button",{name:"Verify server quote",exact:true}).click();
  await visible(page.getByText("Server verified · $9.99 before tax",{exact:true}));
  await visible(page.getByRole("heading",{name:"#1 · The Classic",exact:true}));
  await page.getByText("Prepared ingredient totals",{exact:true}).click();
  await visible(page.getByText("1 oz total",{exact:true}));
  await checkWidth("kitchen rehearsal");
  await page.getByRole("button",{name:"Add Bottled water",exact:true}).click();
  assert.equal(await page.getByText("Server verified · $9.99 before tax",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Verify server quote",exact:true}).click();
  await visible(page.getByText("Saved menu changed. Reload this drop preview and rebuild the bag.",{exact:true}));
  assert.equal(quoteCalls,2);
  await page.goto(origin+"/");
  await page.evaluate(()=>document.fonts.ready);
  await page.locator(".ph-wordmark img").first().waitFor({state:"visible"});
  // Below-fold artwork is lazy-loaded; visibility alone does not put it in the viewport.
  await page.locator(".ph-crew-art img").scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>[...document.querySelectorAll(".ph-wordmark img,.ph-crew-art img")].every(img=>img.complete&&img.naturalWidth>0));
  await page.evaluate(()=>window.scrollTo(0,0));
  assert.equal(await page.locator(".storefront-shell").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(245, 232, 208)");
  const heroArt=page.locator(".ph-comic-hero img");
  await heroArt.waitFor({state:"visible"});assert.match(await heroArt.getAttribute("src"),/\/brand\/comic\/main\.webp$/);
  assert.equal(await page.locator(".ph-comic-how .ph-comic-panel").count(),3);
  assert.equal(await page.locator(".ph-comic-crew-grid .ph-comic-character").count(),7);
  const individualSources=await page.locator(".ph-comic-crew-grid img").evaluateAll(imgs=>imgs.map(img=>img.getAttribute("src")));
  assert.deepEqual(individualSources.map(src=>src.split("/").pop()).sort(),["cowboy.webp","detective.webp","diner.webp","fisherman.webp","flower.webp","main.webp","scientist.webp"]);
  for(const src of individualSources){const asset=await context.request.get(origin+src);assert.equal(asset.status(),200,"Missing original character art: "+src);assert.match(asset.headers()["content-type"]??"",/image\/webp/);}
  await visible(page.locator(".ph-issue-masthead"));
  assert.equal(await page.locator(".ph-cover-sticker").count(),1);
  assert.equal(await page.locator(".ph-scroll-panel.ph-comic-panel").count(),3);
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await page.locator(".ph-comic-panel .ph-comic-art").first().evaluate(el=>getComputedStyle(el).animationName),"none");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await checkWidth("rebranded homepage");
  await page.screenshot({path:"ui-audit-results/home-"+width+".png",fullPage:true});
  await page.getByRole("link",{name:"Meet the Crew",exact:false}).first().click();
  await page.waitForURL(url=>url.pathname==="/crew"); await visible(page.getByRole("heading",{name:"Meet the Crew.",exact:true,level:1}));
  assert.equal(await page.locator(".ph-profile-card").count(),7);
  const crewDirectory=page.getByRole("navigation",{name:"Jump to character",exact:true});await visible(crewDirectory);assert.equal(await crewDirectory.getByRole("link").count(),7);await crewDirectory.getByRole("link",{name:"Dr. Mash",exact:true}).click();await page.waitForURL(url=>url.hash==="#dr-mash");assert.equal(await page.locator("#dr-mash").getAttribute("tabindex"),"-1");
  assert.equal(await page.locator(".ph-profile-lead").count(),1);
  assert.equal(await page.locator(".ph-profile-lead h2").innerText(),"Bud the Spud");
  assert.deepEqual(await page.locator(".ph-profile-card h2").allTextContents(),["Bud the Spud","Dr. Mash","Spudnik","Buck Russet","Betty Baker","Sunny Sprout","Grumpy Gus"]);
  assert.equal(await page.locator(".ph-character-speech").count(),7);
  assert.equal(await page.locator(".ph-profile-art img[alt]:not([alt=''])").count(),7);
  // Exercise each real lazy-loaded character image, including those below the mobile fold.
  for(const img of await page.locator(".ph-profile-art img").all()){
   await img.scrollIntoViewIfNeeded();
   await img.evaluate(el=>el.decode());
   assert.ok(await img.evaluate(el=>el.complete&&el.naturalWidth>0));
  }
  await page.evaluate(()=>window.scrollTo(0,0));
  await checkWidth("Potato Patch");
  await page.screenshot({path:"ui-audit-results/crew-"+width+".png",fullPage:true});
  const missing=await page.goto(origin+"/__audit_missing_route");assert.equal(missing.status(),404);await visible(page.getByRole("heading",{name:"Well, spud.",exact:true}));assert.equal(await page.getByRole("link",{name:"Find pickup drops",exact:true}).getAttribute("href"),"/drops");await checkWidth("branded not found");await page.screenshot({path:"ui-audit-results/not-found-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=brand-home");
  await visible(page.getByRole("heading",{name:"Well, hey there, spud!",exact:true}));await checkWidth("Bud greeting");await page.locator(".ph-bud-popup").evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));assert.ok(await page.evaluate(()=>{const close=document.querySelector(".ph-bud-close").getBoundingClientRect(),title=document.querySelector("#bud-popup-title").getBoundingClientRect();return close.bottom<=title.top||close.left>=title.right;}),"Bud welcome close control overlaps title");await page.screenshot({path:"ui-audit-results/bud-welcome-"+width+".png",fullPage:true});await page.getByRole("button",{name:"Dismiss Bud welcome",exact:true}).click();assert.equal(await page.locator("#bud-welcome-popup").count(),0);
  const carousel=page.getByRole("region",{name:"Featured potatoes",exact:true});await visible(carousel);await carousel.getByRole("button",{name:"Pause slideshow",exact:true}).click();
  // PH-054B: genuine owner-provided product imagery, no autoplay video or broken placeholder.
  const heroPhoto=page.locator(".ph-featured-photo img");
  await visible(heroPhoto);
  await heroPhoto.evaluate(async img=>{await img.decode();if(!img.naturalWidth||!img.naturalHeight)throw Error("Product image failed");});
  assert.equal(await page.locator(".ph-brand-home video").count(),0);
  assert.equal(await page.locator(".ph-featured-film").count(),0);
  assert.match(await page.locator(".ph-featured-caption").innerText(),/mac and cheese/i);await carousel.getByRole("button",{name:"Next featured potato",exact:true}).click();assert.equal(await carousel.getByRole("button",{name:"Show The Pothead",exact:true}).getAttribute("aria-pressed"),"true");await visible(carousel.getByText("Representative photo",{exact:true}));await carousel.getByRole("button",{name:"Previous featured potato",exact:true}).click();assert.equal(await carousel.getByRole("button",{name:"Show The Pot of Gold",exact:true}).getAttribute("aria-pressed"),"true");await visible(carousel.getByText("Actual product",{exact:true}));
  assert.equal(await page.locator(".ph-build-editorial a").getAttribute("href"),"/menu");

  assert.equal(await page.locator(".ph-brand-home .ph-world-directory").count(),0);
  assert.equal(await page.locator(".ph-bud-tap,.ph-bud-welcome").count(),0);
  await page.emulateMedia({reducedMotion:"reduce"});await carousel.getByRole("button",{name:/slideshow/}).waitFor({state:"hidden"});assert.equal(await page.locator(".ph-showcase").evaluate(el=>getComputedStyle(el).animationName),"none");await page.emulateMedia({reducedMotion:"no-preference"});
  assert.equal(await page.locator('#orders a[href="/orders"]').count(),1);
  const discoveryNav=page.getByRole("navigation",{name:width<=850?"Mobile storefront navigation":"Storefront navigation"});
  await visible(discoveryNav);await assertNav("Home");
  assert.equal(await discoveryNav.getByRole("link",{name:"Menu",exact:true}).getAttribute("href"),"/menu");
  await visible(page.getByText("Preview storefront · no real sales.",{exact:true}));
  const dropLink=discoveryNav.getByRole("link",{name:"Drops",exact:true});
  assert.equal(await dropLink.getAttribute("href"),"/drops");
  await dropLink.click();
  await page.waitForURL(url=>url.pathname==="/drops");await assertNav("Drops");await visible(page.getByRole("heading",{name:"Find your drop.",exact:true}));assert.equal(await page.locator(".ph-brand-home").count(),0);await checkWidth("dedicated drops");await page.screenshot({path:"ui-audit-results/drops-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=brand-home");assert.equal(await page.evaluate(()=>sessionStorage.getItem("pothead:bud-welcome:0")),"seen");await page.getByRole("button",{name:"Welcome message",exact:true}).click();await visible(page.getByRole("heading",{name:"Well, hey there, spud!",exact:true}));await page.getByRole("button",{name:"Dismiss Bud welcome",exact:true}).focus();await page.keyboard.press("Escape");await page.locator("#bud-welcome-popup").waitFor({state:"detached"});await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==="Welcome message");
  const orderLink=discoveryNav.getByRole("link",{name:"My order",exact:true});assert.equal(await orderLink.getAttribute("href"),"/orders");await orderLink.click();await page.waitForURL(url=>url.pathname==="/orders");await visible(page.getByRole("heading",{name:"My order.",exact:true,level:1}));await assertNav("My order");assert.equal(await page.locator(".ph-brand-home").count(),0);await checkWidth("dedicated order hub");
  await page.goto(origin+"/ui-audit-local?view=orders-hub");await assertNav("My order");assert.equal(await page.getByRole("link",{name:"Find my order",exact:false}).getAttribute("href"),"/checkout");assert.equal(await page.getByRole("link",{name:"Open saved receipt",exact:false}).getAttribute("href"),"/checkout/receipt");await page.getByText("Earlier test orders",{exact:true}).click();assert.equal(await page.getByRole("link",{name:"Open earlier test orders",exact:true}).getAttribute("href"),"/guest/checkout?view=order");await checkWidth("configured order hub");await page.screenshot({path:"ui-audit-results/orders-hub-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=brand-home");
  await checkWidth("discovery storefront");await page.locator(".ph-flagship-cover").evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
  for(const img of await page.locator(".ph-brand-home .ph-comic-art img:visible").all()){await img.scrollIntoViewIfNeeded();await img.evaluate(el=>el.decode());}
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:"ui-audit-results/brand-home-"+width+".png",fullPage:true});await page.screenshot({path:"ui-audit-results/home-first-fold-"+width+".png"});
  await discoveryNav.getByRole("link",{name:"Explore",exact:true}).click();await page.waitForURL(url=>url.pathname==="/explore");await visible(page.getByRole("heading",{name:"Meet the crew. Find your corner.",exact:true,level:1}));await assertNav("Explore");
  assert.equal(await page.locator(".ph-brand-home").count(),0);assert.equal(await page.locator(".ph-profile-card").count(),7);assert.equal(await page.getByRole("navigation",{name:"Explore character experiences"}).getByRole("link").count(),7);
  assert.equal(await page.locator("#spud-lab .ph-universe-status").innerText(),"No experiments announced yet.");assert.equal(await page.locator("#secret-stash .ph-universe-status").innerText(),"No new teasers yet.");
  for(const anchor of ["spud-club","spud-lab","secret-stash","good-spud-society","spud-pond"])assert.equal(await page.locator("#"+anchor).count(),1);
  await page.getByRole("navigation",{name:"Explore character experiences"}).locator('a[href="#good-spud-society"]').click();await page.waitForURL(url=>url.hash==="#good-spud-society");await assertNav("Explore");await checkWidth("dedicated explore");await page.screenshot({path:"ui-audit-results/explore-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=character-states");
  for(const state of ["confirmed","preparing","ready","collected"]){const panel=page.locator(`[data-fixture-state="${state}"] .ph-character-moment`);await visible(panel);assert.equal(await panel.getAttribute("data-character"),state==="collected"?"sunny-sprout":"betty-baker");}
  assert.equal(await page.locator("[data-fixture-state=cancelled] .ph-character-moment,[data-fixture-state=refund] .ph-character-moment").count(),0);
  assert.equal(await page.locator("[data-fixture-state=stock] .ph-character-moment").getAttribute("data-character"),"grumpy-gus");
  await checkWidth("transactional character states");
  await page.screenshot({path:"ui-audit-results/character-states-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local");
  await page.waitForFunction(()=>[...document.querySelectorAll(".ph-wordmark img,.ph-mascot-portrait img")].length>=2&&[...document.querySelectorAll(".ph-wordmark img,.ph-mascot-portrait img")].every(img=>img.complete&&img.naturalWidth>0));
  assert.equal(await page.locator(".storefront-shell").evaluate(el=>getComputedStyle(el).color),"rgb(37, 34, 30)");
  assert.equal(await page.locator(".ph-chapter-progress button[aria-current=step]").innerText().then(s=>s.replace(/\s+/g," ").trim()),"01 Drop");
  await page.getByRole("button",{name:/Fictional UI audit drop/}).click();
  await page.getByRole("button",{name:"Add Fixture potato"}).click();
  await visible(page.locator(".ph-bag-capacity"));
  assert.equal(await page.locator(".ph-capacity-pips [data-filled=true]").count(),1);
  assert.equal(await page.locator(".ph-chapter-progress button[aria-current=step]").innerText().then(s=>s.replace(/\s+/g," ").trim()),"02 Potatoes");
  await assertNav("Drops");if(width<=800){const bag=await page.locator(".ph-bag").boundingBox(),cta=await page.locator(".ph-bag-next").boundingBox(),nav=await sharedNav().boundingBox();assert.ok(bag&&cta&&nav&&bag.y>=0&&cta.y+cta.height<=nav.y+1&&cta.height>=44,"Mobile checkout action overlaps navigation");}
  await checkWidth("bag");
  await page.screenshot({path:"ui-audit-results/bag-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"Continue to pickup",exact:true}).filter({visible:true}).first().click();
  assert.equal(await page.locator(".ph-chapter-progress button[data-completed=true]").count(),2);
  await page.getByRole("radio",{name:/5:00 PM/}).check();
  await page.getByRole("textbox",{name:"First name"}).fill("Fictional");
  await sharedNav().getByRole("link",{name:"Home",exact:true}).click();
  await visible(page.getByRole("alertdialog",{name:"Leave your current build?"}));
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog",{name:"Leave your current build?"}).waitFor({state:"hidden"});
  assert.equal(await page.getByRole("textbox",{name:"First name"}).inputValue(),"Fictional");
  await assertNav("Drops");
  await sharedNav().getByRole("link",{name:"Explore",exact:true}).click();
  await visible(page.getByRole("alertdialog",{name:"Leave your current build?"}));
  await page.getByRole("button",{name:"Keep building",exact:true}).click();
  assert.equal(await page.getByRole("textbox",{name:"First name"}).inputValue(),"Fictional");
  assert.equal(await page.getByRole("radio",{name:/5:00 PM/}).isChecked(),true);

  assert.equal(await page.locator(".ph-step-lockup .ph-comic-mini img").count(),1);
  await checkWidth("checkout");
  await page.screenshot({path:"ui-audit-results/checkout-"+width+".png",fullPage:true});
  await page.reload();
  await visible(page.getByText("Your bag has been restored.",{exact:false}));
  assert.equal(await page.getByRole("radio",{name:/5:00 PM/}).isChecked(),true);
  assert.equal(await page.getByRole("textbox",{name:"First name"}).inputValue(),"");
  price=1500;await page.reload();await visible(page.getByText("Availability or pricing changed. Review your restored bag."));
  assert.equal(await page.getByRole("button",{name:"Remove Fixture potato"}).isDisabled(),true);
  reservation=true;await page.goto(origin+"/ui-audit-local?view=order");await visible(page.getByRole("heading",{name:"Confirmed",exact:true}));await visible(page.getByText("White Ford F-150"));await visible(page.locator('.ph-order-summary .ph-character-moment[data-character="betty-baker"]'));await assertNav("My order");await page.getByRole("button",{name:"Change vehicle",exact:true}).click();await page.getByRole("textbox",{name:"Color",exact:true}).fill("Blue");await sharedNav().getByRole("link",{name:"Home",exact:true}).click();await visible(page.getByRole("alertdialog",{name:"Leave your current build?"}));await page.getByRole("button",{name:"Keep building",exact:true}).click();assert.equal(await page.getByRole("textbox",{name:"Color",exact:true}).inputValue(),"Blue");await page.getByRole("button",{name:"Cancel edit",exact:true}).click();await visible(page.getByText("White Ford F-150"));await checkWidth("receipt");await page.screenshot({path:"ui-audit-results/receipt-"+width+".png",fullPage:true});
  // Customer bag persistence never includes notes or checkout credentials; all requests remain local fixtures.
  await page.goto(origin+"/ui-audit-local?view=customer-bag");
  await page.getByRole("button",{name:"Customize The Classic",exact:true}).click();
  await page.getByRole("button",{name:"Add to bag · $9.99",exact:true}).click();
  await page.getByRole("button",{name:"Add Bottled water",exact:true}).click();
  const bagKey="pothead:v2:bag:"+drop;
  await page.waitForFunction(key=>JSON.parse(sessionStorage.getItem(key)||"null")?.extras.drinks.bottled_water===1,bagKey);
  await sharedNav().getByRole("link",{name:"Home",exact:true}).click();
  await page.waitForURL(origin+"/");
  await page.goto(origin+"/ui-audit-local?view=customer-bag");
  await visible(page.getByRole("button",{name:"View saved bag (1) · $9.99",exact:true}));
  await page.getByRole("button",{name:"View saved bag (1) · $9.99",exact:true}).click();
  await visible(page.getByRole("button",{name:"Checkout · $9.99",exact:true}));
  assert.equal(await page.getByRole("button",{name:"Remove Bottled water",exact:true}).isDisabled(),false);
  await page.reload();
  await visible(page.getByRole("button",{name:"View saved bag (1) · $9.99",exact:true}));
  await page.getByRole("button",{name:"View saved bag (1) · $9.99",exact:true}).click();
  await page.getByRole("button",{name:"Checkout · $9.99",exact:true}).click();
  await visible(page.getByRole("heading",{name:"Choose pickup.",exact:true}));
  const continuePickup=page.getByRole("button",{name:"Continue to pickup details",exact:true});
  assert.equal(await continuePickup.isDisabled(),true);
  await page.locator(".ph-checkout-slot input").first().check();
  assert.equal(await continuePickup.isDisabled(),false);
  assert.match(await page.locator(".ph-checkout-steps [aria-current=step]").innerText(),/1\s*Pickup time/);
  await checkWidth("V2 pickup selection");await page.screenshot({path:"ui-audit-results/v2-pickup-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"← Back to bag",exact:true}).click();
  await visible(page.getByRole("button",{name:"Checkout · $9.99",exact:true}));
  await page.goto(origin+"/ui-audit-local?view=customer-bag-sold-out");
  const soldOutClassic=page.getByRole("button",{name:"Customize The Classic",exact:true});
  await visible(soldOutClassic);
  assert.equal(await soldOutClassic.isDisabled(),true);
  assert.equal(await soldOutClassic.innerText(),"Sold out");

  await visible(page.getByText("Your previous bag is no longer available. Build a fresh one from this menu.",{exact:true}));
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),bagKey),null);
  await page.goto(origin+"/ui-audit-local?view=customer-bag");
  await page.getByRole("button",{name:"Customize The Classic",exact:true}).click();
  await page.getByRole("button",{name:"Add to bag · $9.99",exact:true}).click();
  await page.waitForFunction(key=>!!sessionStorage.getItem(key),bagKey);
  await page.goto(origin+"/ui-audit-local?view=customer-bag-revised");
  await visible(page.getByText("Your previous bag is no longer available. Build a fresh one from this menu.",{exact:true}));
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),bagKey),null);
  await page.goto(origin+"/ui-audit-local?view=customer-menu-nav");await assertNav("Menu");assert.equal(await sharedNav().getByRole("link",{name:"Menu",exact:true}).getAttribute("href"),"/menu?customer=1&drop="+drop);
  // Remember only the public drop preference; revalidate against fresh open-drop IDs.
  const expectMenuLink=async href=>{await page.waitForFunction(({href,mobile})=>document.querySelector((mobile?".ph-explore-bottom":".ph-explore-desktop")+' a[href="'+href+'"] span')?.textContent==="Menu",{href,mobile:width<=850});};
  await page.goto(origin+"/ui-audit-local?view=nav-multiple");await expectMenuLink("/menu?customer=1&drop="+drop);
  await page.reload();await expectMenuLink("/menu?customer=1&drop="+drop);
  await page.evaluate(()=>sessionStorage.setItem("pothead:v2:menu-drop","99999999-9999-4999-8999-999999999999"));
  await page.reload();await expectMenuLink("/drops");assert.equal(await page.evaluate(()=>sessionStorage.getItem("pothead:v2:menu-drop")),null);
  await page.goto(origin+"/ui-audit-local?view=customer-menu-nav");await assertNav("Menu");
  await page.goto(origin+"/ui-audit-local?view=customer-checkout");
  await visible(page.getByRole("heading",{name:"Pickup & payment.",exact:true}));await assertNav("My order");await expectMenuLink("/menu?customer=1&drop="+drop);
  await visible(page.getByText("Secure test payment",{exact:true}));await visible(page.getByText("CURBSIDE IDENTIFICATION",{exact:true}));
  const pickupName=page.getByRole("textbox",{name:"Pickup name",exact:true});await visible(pickupName);await page.waitForFunction(()=>document.querySelector('input[autocomplete="name"]')?.value==="Fictional Customer");
  await pickupName.fill("Fictional Changed");await sharedNav().getByRole("link",{name:"Explore",exact:true}).click();await visible(page.getByRole("alertdialog",{name:"Leave your current build?"}));await page.getByRole("button",{name:"Keep building",exact:true}).click();assert.equal(await pickupName.inputValue(),"Fictional Changed");await assertNav("My order");await checkWidth("V2 checkout navigation");await page.screenshot({path:"ui-audit-results/v2-checkout-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=customer-receipt");await visible(page.getByRole("heading",{name:"My saved receipt",exact:true}));await assertNav("My order");await expectMenuLink("/menu?customer=1&drop="+drop);await checkWidth("V2 saved receipt navigation");await page.screenshot({path:"ui-audit-results/v2-recovery-empty-"+width+".png",fullPage:true});
  v2Payment="attached";await page.goto(origin+"/ui-audit-local?view=customer-checkout");
  await visible(page.getByRole("heading",{name:"Waiting for payment confirmation",exact:true}));
  assert.equal(await page.locator(".ph-order-status-card").count(),0);await checkWidth("V2 payment pending");await page.screenshot({path:"ui-audit-results/v2-payment-pending-"+width+".png",fullPage:true});
  // PAY-05: exercise the real component with a controllable clock in a separate local-only page.
  if(width===390){
   const pollPage=await context.newPage();
   try{
    await pollPage.addInitScript(()=>{let hidden=false;Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>hidden?"hidden":"visible"});window.__phSetHidden=value=>{hidden=value;document.dispatchEvent(new Event("visibilitychange"));};});
    await pollPage.clock.install();
    await pollPage.goto(origin+"/ui-audit-local?view=customer-checkout");
    const pendingHeading=pollPage.getByRole("heading",{name:"Waiting for payment confirmation",exact:true});
    await visible(pendingHeading);
    // Park the first page to prevent its timer from contributing to the shared fixture count.
    await page.goto(origin+"/ui-audit-local?view=customer-receipt");
    await visible(pollPage.getByRole("button",{name:"Check order status",exact:true}));
    await pollPage.evaluate(()=>window.__phSetHidden(true));
    let base=paymentStatusReads;
    await pollPage.clock.fastForward(60000);
    assert.equal(paymentStatusReads,base,"hidden checkout must not poll");
    await pollPage.evaluate(()=>window.__phSetHidden(false));
    for(let i=0;i<20;i++){
     const response=pollPage.waitForResponse(r=>r.url().endsWith("/api/customer/v2/payment")&&r.request().postDataJSON()?.action==="status");
     await pollPage.clock.fastForward(16000);
     await response;
     await pollPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    }
    assert.equal(paymentStatusReads,base+20,"automatic budget must stop at twenty");
    await pollPage.clock.fastForward(60000);
    assert.equal(paymentStatusReads,base+20,"exhausted budget must not poll");
    const manual=pollPage.waitForResponse(r=>r.url().endsWith("/api/customer/v2/payment")&&r.request().postDataJSON()?.action==="status");
    await pollPage.getByRole("button",{name:"Check order status",exact:true}).click();await manual;
    await pollPage.getByRole("button",{name:"Check order status",exact:true}).waitFor({state:"visible"});
    await pollPage.clock.fastForward(60000);
    assert.equal(paymentStatusReads,base+21,"manual refresh must not reset automatic budget");
    console.log("PAY-05 PASS: hidden pause, twenty-check ceiling, manual fallback without reset");
   }finally{await pollPage.close();}
   await page.goto(origin+"/ui-audit-local?view=customer-checkout");
   await visible(page.getByRole("heading",{name:"Waiting for payment confirmation",exact:true}));
  }
  v2Payment="paid";v2Tracking="confirmed";await page.getByRole("button",{name:"Check order status",exact:true}).click();
  await visible(page.getByRole("heading",{name:"Order confirmed",exact:true}));await visible(page.getByRole("link",{name:/Open saved receipt/}));await checkWidth("V2 confirmed");await page.screenshot({path:"ui-audit-results/v2-confirmed-"+width+".png",fullPage:true});
  v2Tracking="preparing";await page.getByRole("button",{name:"Refresh order status",exact:true}).click();await visible(page.getByRole("heading",{name:"Getting loaded",exact:true}));
  v2Tracking="ready";await page.getByRole("button",{name:"Refresh order status",exact:true}).click();await visible(page.getByRole("heading",{name:"Ready for pickup",exact:true}));await visible(page.getByText(/Arrive during your pickup window/));await checkWidth("V2 ready");await page.screenshot({path:"ui-audit-results/v2-ready-"+width+".png",fullPage:true});
  v2TrackingUnavailable=true;await page.getByRole("button",{name:"Refresh order status",exact:true}).click();await visible(page.getByRole("heading",{name:"Last recorded: Ready for pickup",exact:true}));assert.equal(await page.getByText(/Arrive during your pickup window/).count(),0);assert.equal(await page.locator(".ph-order-timeline [aria-current=step]").count(),0);
  v2TrackingUnavailable=false;v2Refund="approved";await page.getByRole("button",{name:"Refresh order status",exact:true}).click();await visible(page.getByRole("heading",{name:"Cancellation pending",exact:true}));assert.equal(await page.locator(".ph-tracking-steps").count(),0);assert.equal(await page.locator(".ph-order-status-card .ph-character-moment").count(),0);await visible(page.getByText(/Refund completion has not been verified/));v2Refund="succeeded";await page.getByRole("button",{name:"Refresh order status",exact:true}).click();await visible(page.getByRole("heading",{name:"Order cancelled · refunded",exact:true}));assert.equal(await page.locator(".ph-tracking-steps").count(),0);assert.equal(await page.locator(".ph-order-status-card .ph-character-moment").count(),0);await checkWidth("V2 refunded");await page.screenshot({path:"ui-audit-results/v2-refunded-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=customer-receipt");await visible(page.getByRole("heading",{name:"Order cancelled · refunded",exact:true}));await visible(page.getByRole("button",{name:"Show recovery code",exact:true}));assert.equal(await page.getByRole("textbox",{name:"Private receipt recovery code"}).count(),0);await checkWidth("V2 saved receipt");await page.screenshot({path:"ui-audit-results/v2-receipt-saved-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"Show recovery code",exact:true}).click();await visible(page.getByRole("textbox",{name:"Private receipt recovery code",exact:true}));assert.equal(await page.getByRole("textbox",{name:"Private receipt recovery code",exact:true}).inputValue(),order+"."+"a".repeat(64));await page.getByRole("button",{name:"Hide code",exact:true}).click();assert.equal(await page.getByRole("textbox",{name:"Private receipt recovery code",exact:true}).count(),0);
  v2Receipt=false;slowReceiptRead=true;await page.goto(origin+"/ui-audit-local?view=customer-receipt");const recovery=page.getByLabel("Private recovery code",{exact:true});await recovery.fill(order+"."+"b".repeat(64));assert.equal(await page.getByRole("button",{name:"Checking access…",exact:true}).isDisabled(),true);await page.getByRole("button",{name:"Open receipt",exact:true}).click();await visible(page.getByRole("alert").filter({hasText:"Receipt access could not be verified"}));assert.equal(await page.getByRole("textbox",{name:"Private receipt recovery code",exact:true}).count(),0);slowReceiptRead=false;await recovery.fill(order+"."+"a".repeat(64));await page.getByRole("button",{name:"Open receipt",exact:true}).click();await visible(page.getByRole("heading",{name:"Order cancelled · refunded",exact:true}));assert.equal(await recovery.inputValue(),"");
  v2Refund="none";v2Tracking="collected";await page.goto(origin+"/ui-audit-local?view=customer-checkout");await visible(page.getByRole("heading",{name:"Order collected",exact:true}));assert.equal(await page.getByText(/Arrive during your pickup window/).count(),0);await checkWidth("V2 collected");await page.screenshot({path:"ui-audit-results/v2-collected-"+width+".png",fullPage:true});
  v2Payment="reserved";v2Tracking="confirmed";v2Refund="none";v2Receipt=false;

  await page.goto(origin+"/ui-audit-local?view=owner");await visible(page.getByRole("heading",{name:"Orders in progress"}));
  await page.waitForFunction(()=>{const img=document.querySelector(".owner-brand .ph-wordmark img");return !!img&&img.complete&&img.naturalWidth>0});assert.equal(await page.locator(".owner-app .ph-mascot-portrait").count(),0);
  // PH-054A2: assess actual computed foreground and opaque tile background, not just intended tokens.
  const metricContrast=async()=>page.locator(".owner-metric-action").evaluateAll(tiles=>{
   const luminance=rgb=>{const channels=rgb.match(/[0-9.]+/g)?.slice(0,3).map(Number);if(!channels||channels.length!==3)throw Error("Unexpected computed color "+rgb);const l=channels.map(c=>{const x=c/255;return x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)});return .2126*l[0]+.7152*l[1]+.0722*l[2];};
   return tiles.flatMap(tile=>{const bg=getComputedStyle(tile).backgroundColor;if(!bg.startsWith("rgb("))throw Error("Tile must have opaque background");return [...tile.querySelectorAll(".owner-metric-label,strong,small")].map(el=>{const fg=getComputedStyle(el).color;const a=luminance(fg),b=luminance(bg);return {queue:tile.getAttribute("data-queue"),text:el.tagName,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};});});
  });
  const assertMetricContrast=async()=>{const pairs=await metricContrast();assert.equal(pairs.length,12);for(const pair of pairs)assert.ok(pair.ratio>=4.5,"Owner metric contrast: "+JSON.stringify(pair));};
  await assertMetricContrast();
  if(width>=768){await page.locator(".owner-metric-action").first().hover();await assertMetricContrast();await page.mouse.move(0,0);}
  await page.emulateMedia({colorScheme:"dark"});await assertMetricContrast();await page.emulateMedia({colorScheme:"light"});
  await visible(page.getByRole("heading",{name:"Order status breakdown",exact:true}));assert.equal(await page.locator(".owner-chart-filter[data-queue=confirmed] strong").innerText(),"1");assert.equal(await page.locator(".owner-chart-filter[data-queue=ready] strong").innerText(),"1");assert.equal(await page.locator(".owner-workload-row").count(),1);assert.match(await page.locator(".owner-workload-row").innerText(),/2\s+potatoes/);await checkWidth("overview");if(width<=700){assert.ok(await page.locator(".owner-sidebar").evaluate(el=>el.getBoundingClientRect().height)<190,"Owner mobile header exceeds 190px");}await page.screenshot({path:"ui-audit-results/overview-"+width+".png",fullPage:true});
  const nav=async label=>{if(width<=700)await page.getByLabel("Go to section").selectOption(label);else await page.getByRole("navigation",{name:"Owner workspace"}).getByRole("button",{name:label,exact:true}).click();};
  const section=async (id,label)=>{await nav(width<=700?id:label);await visible(page.getByRole("heading",{name:label,exact:true,level:1}));await checkWidth(label);};
  await page.locator(".owner-chart-filter[data-queue=ready]").click();await visible(page.getByRole("heading",{name:"Orders",exact:true,level:1}));assert.equal(await page.locator(".owner-queue-table tbody tr").count(),1);await page.getByRole("button",{name:"Active 2",exact:true}).click();assert.equal(await page.locator(".owner-queue-table tbody tr").count(),2);await page.getByLabel("Sort orders",{exact:true}).selectOption("value_desc");assert.equal(await page.locator(".owner-queue-table th[aria-sort=descending]").innerText(),"Subtotal");await page.getByRole("button",{name:"Cards",exact:true}).click();assert.equal(await page.locator(".owner-queue-card-list .owner-order-row").count(),2);await page.getByRole("button",{name:"Table",exact:true}).click();await checkWidth("order table");await page.screenshot({path:"ui-audit-results/owner-orders-"+width+".png",fullPage:true});await visible(page.getByRole("button",{name:"Verify pickup in Kitchen"}));assert.equal(await page.getByRole("button",{name:"Mark collected",exact:true}).count(),0);await section("drops","Drops");await visible(page.getByText("2 / 10 booked · 20% utilized",{exact:true}));await checkWidth("drop capacity");await page.screenshot({path:"ui-audit-results/owner-drops-"+width+".png",fullPage:true});await section("menu","Menu & recipes");await page.getByRole("button",{name:"Load menu configuration",exact:true}).click();await page.getByRole("button",{name:/The Classic/}).click();await page.getByRole("spinbutton",{name:"Price (cents)",exact:true}).fill("1099");await page.getByRole("button",{name:"Save draft revision",exact:true}).click();await visible(page.getByText("Draft saved · revision 2", {exact:true}));await page.getByRole("button",{name:"+ New Spud Lab experiment",exact:true}).click();await page.getByLabel("Name",{exact:true}).fill("Fictional experiment 81");await page.getByRole("button",{name:"Save draft revision",exact:true}).click();await visible(page.getByText("Enter an experiment number from 1 to 9999.",{exact:true}));await page.getByRole("spinbutton",{name:"Experiment number",exact:true}).fill("81");await page.getByRole("button",{name:"Save draft revision",exact:true}).click();await visible(page.getByText("Draft saved · revision 1",{exact:true}));assert.equal(labRecord.payload.enabled,false);assert.ok(await page.getByRole("spinbutton",{name:"Experiment number",exact:true}).isDisabled());await page.getByRole("checkbox",{name:"Enabled for future drops",exact:true}).check();await page.getByRole("button",{name:"Save draft revision",exact:true}).click();await visible(page.getByText("Draft saved · revision 2",{exact:true}));assert.equal(labRecord.payload.enabled,true);await page.getByLabel("Draft drop",{exact:true}).selectOption(drop);const labChoice=page.getByRole("checkbox",{name:"Fictional experiment 81 · Experiment #081",exact:true});await visible(labChoice);assert.equal(await labChoice.isChecked(),false);await labChoice.check();assert.equal(await labChoice.isChecked(),true);await labChoice.uncheck();await page.getByLabel("Item limit (blank = drop capacity)",{exact:true}).fill("4");await page.locator(".ph-v2-drop-group").filter({hasText:"Toppings ·"}).locator("summary").click();await page.locator(".ph-v2-drop-options").getByRole("checkbox",{name:"Bacon",exact:true}).uncheck();await page.getByRole("checkbox",{name:"Approve omission: Bacon",exact:true}).check();await page.getByRole("button",{name:"Save menu snapshot",exact:true}).click();await visible(page.getByText("Drop menu saved · snapshot 1",{exact:true}));await checkWidth("V2 menu editor");await page.screenshot({path:"ui-audit-results/owner-menu-"+width+".png",fullPage:true});await section("inventory","Inventory");await visible(page.getByRole("heading",{name:"Fixture potatoes"}));await visible(page.getByRole("region",{name:"Inventory availability",exact:true}));assert.equal(await page.locator(".owner-stock-chart small").innerText(),"90% of on-hand stock available");await checkWidth("stock loaded");await page.screenshot({path:"ui-audit-results/owner-inventory-"+width+".png",fullPage:true});
  await section("kitchen","Kitchen & pickup");await page.getByRole("region",{name:"Kitchen and pickup",exact:true}).locator(".kitchen-scope select").first().selectOption(drop);await visible(page.getByText("White Ford F-150"));await checkWidth("kitchen loaded");await page.screenshot({path:"ui-audit-results/kitchen-"+width+".png",fullPage:true});
  await page.emulateMedia({media:"print"});assert.equal(await page.getByText("White Ford F-150").isVisible(),false);await page.emulateMedia({media:"screen"});await page.waitForFunction(()=>!matchMedia("print").matches);
  await section("finances","Finances");await page.locator("#finance-drop").waitFor({state:"visible"});await page.locator("#finance-drop").selectOption(drop);await visible(page.getByText("Estimated booked contribution",{exact:true}));await visible(page.getByRole("region",{name:"Drop contribution estimate",exact:true}));assert.equal(await page.locator(".owner-report-chart").filter({has:page.getByRole("heading",{name:"Drop contribution estimate",exact:true})}).locator(".owner-report-value").allTextContents().then(v=>v.join("|")),"$14.00|$4.00|$0.00|$10.00");await checkWidth("finance loaded");await page.getByLabel("Customer financial drop",{exact:true}).selectOption(drop);await page.getByRole("button",{name:"Load customer financials",exact:true}).click();await visible(page.getByRole("region",{name:"Test payment reconciliation",exact:true}));assert.deepEqual(await page.getByRole("region",{name:"Test payment reconciliation",exact:true}).locator(".owner-report-value").allTextContents(),["$10.81","$10.81","$0.00"]);assert.equal(await page.locator(".owner-report-table tbody tr").count(),1);await checkWidth("customer financial analytics");await page.screenshot({path:"ui-audit-results/owner-finances-"+width+".png",fullPage:true});
  await section("payments","Payments");await page.getByRole("button",{name:"Refresh recovery queue",exact:true}).click();await visible(page.getByRole("region",{name:"Recovery queue triage",exact:true}));await visible(page.getByRole("heading",{name:"Payment recovery health",exact:true}));await visible(page.getByText(/Recent execution \(not proof of provider success\)/));assert.equal(await page.getByText(/Recovery needs attention/).count(),0);await checkWidth("healthy payment recovery");
  recoveryHealthMode="warning";await page.getByRole("button",{name:"Refresh recovery queue",exact:true}).click();await visible(page.getByText(/Recovery needs attention/));await visible(page.getByText(/Scheduler dispatch: stale/));await checkWidth("payment recovery warning");
  recoveryHealthMode="unavailable";await page.getByRole("button",{name:"Refresh recovery queue",exact:true}).click();await visible(page.getByText("Health snapshot unavailable. Scheduler and queue health are unverified.",{exact:true}));assert.equal(await page.getByRole("heading",{name:"Payment recovery health",exact:true}).count(),0);await visible(page.getByRole("region",{name:"Recovery queue triage",exact:true}));
  recoveryHealthMode="healthy";await page.getByRole("button",{name:"Refresh recovery queue",exact:true}).click();await visible(page.getByRole("heading",{name:"Payment recovery health",exact:true}));assert.deepEqual(await page.getByRole("region",{name:"Recovery queue triage",exact:true}).locator(".owner-report-value").allTextContents(),["1","1"]);await page.locator("#payment-drop").selectOption(drop);await visible(page.getByRole("heading",{name:/Verified test orders/}));await checkWidth("payments loaded");await page.screenshot({path:"ui-audit-results/owner-payments-"+width+".png",fullPage:true});await page.getByRole("button",{name:"Customer notifications",exact:true}).click();await page.locator("#notification-drop").selectOption(drop);await visible(page.getByText("0 notification intents in selected drop"));await checkWidth("notifications");await page.screenshot({path:"ui-audit-results/owner-notifications-"+width+".png",fullPage:true});
  await section("brand","Brand & promotions");await page.getByRole("button",{name:"Load brand content",exact:true}).click();await page.getByLabel("Signature phrase",{exact:true}).fill("Fixture phrase");await visible(page.getByRole("region",{name:"Content draft preview",exact:true}).getByText("Fixture phrase",{exact:true}));await page.getByRole("button",{name:"Save draft",exact:true}).click();await visible(page.getByText("Saved · draft · revision 1",{exact:true}));assert.equal(brandRecords[0].payload.phrase,"Fixture phrase");await page.getByRole("button",{name:"Promotions & Secret Stash",exact:true}).click();await page.getByRole("button",{name:"Save draft",exact:true}).click();await visible(page.getByText("Enter a campaign title.",{exact:true}));await page.getByLabel("Title",{exact:true}).fill("CLASSIFIED: Something is brewing");await visible(page.getByRole("region",{name:"Content draft preview",exact:true}).getByRole("heading",{name:"CLASSIFIED: Something is brewing",exact:true}));await page.getByLabel("Message",{exact:true}).fill("Spudnik has intercepted a secret transmission from Dr. Mash’s laboratory.");await page.getByRole("combobox",{name:"Placement",exact:true}).selectOption("secret_stash");await page.getByText("Campaign identifier (optional)",{exact:true}).click();await page.getByLabel("Campaign key",{exact:true}).fill("bud-welcome");await page.getByRole("button",{name:"Save draft",exact:true}).click();await visible(page.getByText("Use the Bud welcome popup editor for this reserved campaign identifier.",{exact:true}));assert.equal(brandRecords.filter(r=>r.key==="bud-welcome").length,0);await page.getByLabel("Campaign key",{exact:true}).fill("");await page.getByRole("button",{name:"Save draft",exact:true}).click();await visible(page.getByText("Saved · draft · revision 1",{exact:true}));const campaign=brandRecords.find(r=>r.kind==="promotion");assert.equal(campaign.status,"draft");await page.getByRole("button",{name:"Publish content",exact:true}).click();await visible(page.getByText("Saved · published · revision 2",{exact:true}));assert.equal(brandRecords.find(r=>r.key===campaign.key).status,"published");await page.getByRole("button",{name:"Archive content",exact:true}).click();await visible(page.getByText("Saved · archived · revision 3",{exact:true}));assert.equal(brandRecords.find(r=>r.key===campaign.key).status,"archived");await page.getByRole("button",{name:"Bud welcome popup",exact:true}).click();await page.getByLabel("Title",{exact:true}).fill("A fixture welcome from Bud");await page.getByLabel("Message",{exact:true}).fill("A published greeting for the browser test.");await visible(page.getByRole("region",{name:"Content draft preview",exact:true}).getByText("A published greeting for the browser test.",{exact:true}));await page.getByRole("button",{name:"Publish content",exact:true}).click();await visible(page.getByText("Saved · published · revision 1", {exact:true}));assert.equal(brandRecords.find(r=>r.key==="bud-welcome").payload.title,"A fixture welcome from Bud");await checkWidth("brand editor");await page.screenshot({path:"ui-audit-results/brand-owner-"+width+".png",fullPage:true});
  if(width===390){await page.setViewportSize({width:320,height:425});await page.goto(origin+"/ui-audit-local?view=welcome-long");await visible(page.getByRole("heading",{name:"Welcome to The Pothead and our wonderfully loaded East Texas potato adventure",exact:true}));await checkWidth("long welcome at narrow/short viewport");assert.ok(await page.locator(".ph-bud-popup").evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&el.scrollHeight>=el.clientHeight;}));await page.getByRole("button",{name:"Dismiss Bud welcome",exact:true}).click();await page.setViewportSize({width,height:850});}
  await page.goto(origin+"/ui-audit-local?view=welcome-published");await visible(page.getByRole("heading",{name:"A fixture welcome from Bud",exact:true}));assert.equal(await page.locator(".ph-campaign-list").count(),0);await page.getByRole("button",{name:"Dismiss Bud welcome",exact:true}).click();
  await page.goto(origin+"/ui-audit-local?view=brand-discovery");await visible(page.getByText("1 pickup drop open now.",{exact:true}));await expectMenuLink("/menu?customer=1&drop="+drop);assert.equal(await page.locator(".ph-flagship-copy a").first().getAttribute("href"),"/menu?customer=1&drop="+drop);assert.equal(await page.locator(".ph-build-editorial a").getAttribute("href"),"/menu?customer=1&drop="+drop);await visible(page.getByText("1 pickup drop open",{exact:true}));await page.goto(origin+"/ui-audit-local?view=drops-discovery");await visible(page.getByRole("heading",{name:"Fictional release",exact:true}));await assertNav("Drops");assert.equal(await page.getByRole("link",{name:"View drop menu",exact:false}).getAttribute("href"),"/menu?customer=1&drop="+drop);assert.equal(await page.locator(".ph-drop-release[data-state=sold_out] a").count(),0);assert.equal(await page.locator(".ph-drop-release[data-state=no_pickup] a").count(),0);await checkWidth("drop release cards");await page.screenshot({path:"ui-audit-results/drop-discovery-"+width+".png",fullPage:true});await page.goto(origin+"/ui-audit-local?view=explore-discovery");await visible(page.getByRole("heading",{name:"Fictional experiment",exact:true}));assert.equal(await page.getByRole("link",{name:"Explore this release",exact:false}).getAttribute("href"),"/menu?customer=1&drop="+drop+"#lab-menu-heading");assert.equal(await page.locator(".ph-release-card").filter({hasText:"Fictional sold-out experiment"}).getByRole("link").count(),0);await checkWidth("published drop discovery");await page.screenshot({path:"ui-audit-results/drop-discovery-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=brand-archive");await visible(page.getByRole("heading",{name:"Spud Pond",exact:true}));await page.getByText("Past experiments (1)",{exact:true}).click();await visible(page.getByRole("heading",{name:"Fictional past experiment",exact:true}));assert.equal(await page.locator("#spud-pond .ph-release-card a,#spud-pond .ph-release-card button").count(),0);await checkWidth("past experiment archive");await page.screenshot({path:"ui-audit-results/spud-pond-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=brand-published");await visible(page.getByText("Fictional scheduled teaser",{exact:true}));assert.equal(await page.locator("#secret-stash .ph-universe-status").count(),0);await checkWidth("published promotion");await page.screenshot({path:"ui-audit-results/secret-stash-"+width+".png",fullPage:true});
  await page.goto(origin+"/ui-audit-local?view=owner");await visible(page.getByRole("heading",{name:"Orders in progress"}));
  await section("settings","Settings");await page.screenshot({path:"ui-audit-results/owner-settings-"+width+".png",fullPage:true});assert.deepEqual(unexpected,[]);console.log("PASS",width);
 }catch(e){failures.push(width+": "+String(e));await page.screenshot({path:"ui-audit-results/failure-"+width+".png",fullPage:true}).catch(()=>{});console.error("FAIL",width,e);console.error("Visible state",await page.evaluate(()=>({heading:document.querySelector(".owner-topbar h1")?.textContent,print:matchMedia("print").matches,controls:[...document.querySelectorAll("#finance-drop,#payment-drop,#notification-drop")].map(el=>({id:el.id,visible:!!el.getClientRects().length,disabled:el.disabled,hiddenAncestor:el.closest("[hidden]")?.getAttribute("aria-label")??null}))})).catch(()=>null));}
 finally{await context.close();}
}
await browser.close();assert.deepEqual(failures,[]);

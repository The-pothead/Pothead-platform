import test from "node:test";
import assert from "node:assert/strict";
const origin="http://127.0.0.1:3210";
const review=origin+"/api/demo/review";
const line=(quantity=1,dropId="pilot",menuId="classic")=>({quantity,dropId,menuId});
const bag=(lines=[line()],dropId="pilot",slotId="s1")=>({lines,dropId,slotId});
const post=async (body,contentType="application/json")=>fetch(review,{method:"POST",headers:{"Content-Type":contentType},body:typeof body==="string"?body:JSON.stringify(body)});
test("preview health is explicit about disabled ordering and disconnected DB",async()=>{const r=await fetch(origin+"/api/health");assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:"ok",mode:"scaffold",database:"not-connected",ordering:"disabled"});});
test("preview renders all six signatures",async()=>{const r=await fetch(origin);assert.equal(r.status,200);const body=await r.text();for(const name of ["The Po-Taco","The Classic","The Pot of Gold","The Pothead","The Hangover","The Hotbox"])assert.ok(body.includes(name));assert.ok(body.includes("Prototype only"));});
test("valid sample cart is checked but creates no order",async()=>{const r=await post(bag([line(2),line(2,"pilot","hotbox")]));assert.equal(r.status,200);assert.match(r.headers.get("cache-control")??"",/no-store/);assert.deepEqual(await r.json(),{ok:true,quantity:4,dropId:"pilot",slotId:"s1",mode:"sample-only",orderCreated:false,paymentCollected:false});});
test("five potatoes, mixed drops, unknown slots and arbitrary fields rejected",async()=>{for(const value of [bag([line(5)]),bag([line(1),line(1,"regular","hotbox")]),bag([line()],"pilot","invalid"),{...bag(),price:1},bag([{...line(),customBuild:"x"}])]){const r=await post(value);assert.equal(r.status,422);assert.equal((await r.json()).ok,false);}});
test("bad content type, malformed JSON, oversized payload and GET rejected",async()=>{assert.equal((await post(bag(),"text/plain")).status,415);assert.equal((await post("{")).status,400);assert.equal((await post(" ".repeat(4100))).status,413);assert.equal((await fetch(review)).status,405);});
test("owner placeholder exposes no operational data",async()=>{const r=await fetch(origin+"/owner");assert.equal(r.status,200);assert.ok((await r.text()).includes("Owner authentication is not enabled yet"));});

test("owner endpoints fail closed without isolated auth configuration",async()=>{const session=await fetch(origin+"/api/owner/session");assert.equal(session.status,503);assert.deepEqual(await session.json(),{authorized:false});for(const path of ["login","logout"]){const r=await fetch(origin+"/api/owner/"+path,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:origin},body:"email=fixture%40example.test&password=fixture"});assert.equal(r.status,503);assert.equal(r.headers.get("set-cookie"),null);}});

test("persistent owner test API disabled absent isolated auth",async()=>{const r=await fetch(origin+"/api/owner/demo");assert.equal(r.status,503);const w=await fetch(origin+"/api/owner/demo",{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:"{}"});assert.equal(w.status,503);});

test("storefront and owner portal share accessible navigation",async()=>{for(const path of ["/","/owner"]){const r=await fetch(origin+path);assert.equal(r.status,200);const body=await r.text();assert.match(body,/<nav[^>]*aria-label="Main navigation"/);assert.ok(body.includes("Owner Sign In"));assert.match(body,/href="\/owner"/);assert.match(body,/href="\/#order"/);if(path==="/")assert.match(body,/id="order"/);}});

test("same-origin referrer policy permits secure native login form submission",async()=>{for(const path of ["/","/owner"]){const r=await fetch(origin+path);assert.equal(r.headers.get("referrer-policy"),"same-origin");}});

test("guest route fails closed without isolated preview",async()=>{const r=await fetch(origin+"/guest");assert.equal(r.status,200);assert.ok((await r.text()).includes("Guest testing is not enabled."));const w=await fetch(origin+"/api/guest/demo",{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:"{}"});assert.equal(w.status,503);});

test("unauthorized owner response does not render protected workspace navigation",async()=>{const r=await fetch(origin+"/owner");const body=await r.text();assert.equal(r.status,200);assert.ok(!body.includes('aria-label="Owner workspace"'));assert.ok(!body.includes("Booked demo value"));});

test("commerce endpoints remain disabled without preview secrets",async()=>{for(const path of ["/api/guest/checkout","/api/stripe/webhook","/api/commerce/recover","/api/commerce/refunds/recover"]){const r=await fetch(origin+path,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:"{}"});assert.equal(r.status,503);}});

test("sandbox preflight and manual recovery fail closed without preview owner",async()=>{assert.equal((await fetch(origin+"/api/owner/sandbox")).status,503);assert.equal((await fetch(origin+"/api/owner/sandbox",{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:'{"action":"payment"}'})).status,503);});

test("retired owner checkout returns 410",async()=>{assert.equal((await fetch(origin+"/api/owner/checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,410);});

test("protected checkout status fails closed without configured preview",async()=>{assert.equal((await fetch(origin+"/api/guest/checkout/status",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,503);});

test("paid guest endpoint disabled outside configured sandbox",async()=>{assert.equal((await fetch(origin+"/api/guest/paid",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,503);});

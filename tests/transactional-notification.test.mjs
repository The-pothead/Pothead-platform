import test from "node:test";
import assert from "node:assert/strict";
import {renderNotification} from "../lib/transactional-notification.ts";
const q={kind:"order_confirmed",orderId:"10000000-0000-4000-8000-000000000001",orderStatus:"confirmed",grossCents:1500,pickupStartsAt:"2027-01-05T18:00:00Z",pickupEndsAt:"2027-01-05T18:20:00Z",location:"Test pickup location",items:[{name:"The Hotbox",quantity:1,unitCents:1500}]};
const now=Date.parse("2027-01-05T16:00:00Z");
test("confirmation uses trusted item amount and Chicago pickup window",()=>{
 const r=renderNotification(q,now);
 assert.match(r.text,/Paid: \$15\.00/);
 assert.match(r.text,/12:00 PM CST/);
 assert.match(r.text,/The Hotbox/);
 assert.equal(r.version,1);
});
test("stale fulfillment messages suppressed",()=>{
 for(const orderStatus of ["collected","cancelled"])for(const kind of ["order_confirmed","pickup_ready","pickup_reminder"])assert.equal(renderNotification({...q,kind,orderStatus},now),null);
 assert.equal(renderNotification({...q,kind:"pickup_ready"},now),null);
 assert.equal(renderNotification({...q,kind:"pickup_reminder"},Date.parse(q.pickupStartsAt)),null);
 assert.equal(renderNotification({...q,kind:"pickup_ready",orderStatus:"ready"},Date.parse(q.pickupEndsAt)),null);
 assert.match(renderNotification({...q,kind:"pickup_ready",orderStatus:"ready"},now).subject,/ready/);
});
test("verified refund only; cancellation is a separate fact",()=>{
 const refund={requestId:"10000000-0000-4000-8000-000000000002",amountCents:100,status:"succeeded"};
 assert.match(renderNotification({...q,kind:"refund_succeeded",refund},now).text,/\$1\.00/);
 assert.throws(()=>renderNotification({...q,kind:"refund_succeeded",refund:{...refund,status:"pending"}},now));
 assert.throws(()=>renderNotification({...q,kind:"refund_succeeded",refund:{...refund,amountCents:1501}},now));
 assert.equal(renderNotification({...q,kind:"order_cancelled"},now),null);
 assert.match(renderNotification({...q,kind:"order_cancelled",orderStatus:"cancelled"},now).text,/verified refund will be communicated separately/);
});
test("invalid amounts, injection and ambiguous timezone fail closed",()=>{
 for(const change of [{grossCents:1499},{location:"bad\nBcc: x"},{pickupStartsAt:"2027-01-05T18:00:00"},{items:[{name:"Bad\rName",quantity:1,unitCents:1500}]}])assert.throws(()=>renderNotification({...q,...change},now));
});

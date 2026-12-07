// PH-040B: pure, provider-neutral transactional message rendering.
// No network access, contact lookup, credentials, HTML or customer-provided links.
export const TEMPLATE_VERSION=1;
type Kind="order_confirmed"|"pickup_ready"|"pickup_reminder"|"order_cancelled"|"refund_succeeded";
export type NotificationQuote={kind:Kind;orderId:string;orderStatus:"confirmed"|"preparing"|"ready"|"collected"|"cancelled";grossCents:number;pickupStartsAt:string;pickupEndsAt:string;location:string;items:ReadonlyArray<{name:string;quantity:number;unitCents:number}>;refund?:{requestId:string;amountCents:number;status:"succeeded"}};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const time=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
const cents=(x:number)=>Number.isSafeInteger(x)&&x>0&&x<=4000000;
function safeLine(s:string,max:number){if(typeof s!=="string"||!s.trim()||s.length>max||[...s].some(c=>{const n=c.charCodeAt(0);return n<32||(n>=127&&n<=159)||n===8232||n===8233;}))throw Error("PH_NOTIFICATION_INVALID_QUOTE");return s.trim();}
export function renderNotification(q:NotificationQuote,now:number){
 if(!uuid.test(q.orderId)||!cents(q.grossCents)||!Number.isFinite(now)||!["confirmed","preparing","ready","collected","cancelled"].includes(q.orderStatus)||!Array.isArray(q.items)||q.items.length<1||q.items.length>4)throw Error("PH_NOTIFICATION_INVALID_QUOTE");
 const starts=Date.parse(q.pickupStartsAt),ends=Date.parse(q.pickupEndsAt);
 if(!Number.isFinite(starts)||!Number.isFinite(ends)||ends<=starts||!/(?:Z|[+-]\d{2}:\d{2})$/.test(q.pickupStartsAt)||!/(?:Z|[+-]\d{2}:\d{2})$/.test(q.pickupEndsAt))throw Error("PH_NOTIFICATION_INVALID_QUOTE");
 let total=0,quantity=0;
 const items=q.items.map(i=>{if(!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>4||!cents(i.unitCents))throw Error("PH_NOTIFICATION_INVALID_QUOTE");quantity+=i.quantity;total+=i.quantity*i.unitCents;return i.quantity+" × "+safeLine(i.name,120)+" — "+money(i.quantity*i.unitCents);});
 if(total!==q.grossCents||quantity>4)throw Error("PH_NOTIFICATION_INVALID_QUOTE");
 const pickup="Pickup: "+time.format(starts)+" – "+time.format(ends)+"\nLocation: "+safeLine(q.location,240);
 const reference="Order reference: "+q.orderId;
 const footer="The Pothead\nGet Baked. Get Loaded.";
 let subject:string,body:string;
 switch(q.kind){
 case "order_confirmed":
  if(!["confirmed","preparing","ready"].includes(q.orderStatus)||now>=ends)return null;
  subject="Your Pothead order is confirmed";
  body="Your payment has been confirmed.\n\n"+items.join("\n")+"\nPaid: "+money(total)+"\n\n"+pickup;break;
 case "pickup_ready":
  if(q.orderStatus!=="ready"||now>=ends)return null;
  subject="Your Pothead order is ready";
  body="Your order is ready for pickup.\n\n"+pickup;break;
 case "pickup_reminder":
  if(!["confirmed","preparing","ready"].includes(q.orderStatus)||now>=starts)return null;
  subject="Reminder: your Pothead pickup is coming up";
  body="Your scheduled pickup is coming up.\n\n"+pickup+"\nWe will let you know when your order is ready.";break;
 case "order_cancelled":
  if(q.orderStatus!=="cancelled")return null;
  subject="Your Pothead order was cancelled";
  body="Your order has been cancelled. Please do not travel to collect it. Any verified refund will be communicated separately.";break;
 case "refund_succeeded":
  if(!q.refund||!uuid.test(q.refund.requestId)||q.refund.status!=="succeeded"||!cents(q.refund.amountCents)||q.refund.amountCents>q.grossCents)throw Error("PH_NOTIFICATION_INVALID_REFUND");
  subject="Your Pothead refund was processed";
  body="A refund of "+money(q.refund.amountCents)+" was successfully processed to the original payment method. Your bank may take additional time to show it.\n\n"+(q.orderStatus==="cancelled"?"Your order is cancelled.":"This refund does not itself cancel your order.");break;
 default:throw Error("PH_NOTIFICATION_INVALID_KIND");
 }
 return {version:TEMPLATE_VERSION,subject,text:body+"\n\n"+reference+"\n\n"+footer};
}

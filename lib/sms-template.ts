// Preview-only SMS rehearsal: validates against the same trusted order facts as email.
import {renderNotification,type NotificationQuote} from "./transactional-notification.ts";
export const SMS_TEMPLATE_VERSION=1;
const time=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
export function renderSmsRehearsal(q:NotificationQuote,now:number){
 if(!renderNotification(q,now))return null;
 const at=time.format(Date.parse(q.pickupStartsAt));
 const amount=(n:number)=>"$"+(n/100).toFixed(2);
 let body:string;
 switch(q.kind){
 case "order_confirmed":body="Order confirmed. Paid "+amount(q.grossCents)+". Pickup "+at+".";break;
 case "pickup_reminder":body="Reminder: pickup "+at+". We will notify you when ready.";break;
 case "pickup_ready":body="Your order is ready for pickup. Scheduled pickup "+at+".";break;
 case "order_cancelled":body="Your order was cancelled. Please do not travel to collect it.";break;
 case "refund_succeeded":body="Refund of "+amount(q.refund!.amountCents)+" processed to your original payment method.";break;
 }
 const text="The Pothead: "+body+" See your order receipt for details. Reply STOP to opt out.";
 if(text.length>320||!/^[\x20-\x7e]+$/.test(text))throw Error("PH_SMS_TEMPLATE_INVALID");
 return {version:SMS_TEMPLATE_VERSION,text};
}

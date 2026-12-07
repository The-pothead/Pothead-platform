// Customer-facing presentation of server-verified order state. Never infer fulfillment from time or redirect.
export const ORDER_STEPS=[{id:"confirmed",label:"Confirmed"},{id:"preparing",label:"Preparing"},{id:"ready",label:"Ready for pickup"},{id:"collected",label:"Collected"}] as const;
export function orderPresentation(status:string){
 const index=ORDER_STEPS.findIndex(s=>s.id===status);
 const messages=["Your order is confirmed. We will prepare it for your scheduled pickup.","Your order is being prepared. Check back for pickup readiness.","Your order is ready. Arrive during your scheduled pickup window.","Your order has been collected. Thanks for ordering!"];
 if(status==="cancelled")return {title:"Order cancelled",message:"This order is no longer scheduled for pickup. See the payment details below.",index:-1,active:false};
 if(index<0)return {title:"Status unavailable",message:"Refresh order status to verify the latest information.",index:-1,active:false};
 return {title:ORDER_STEPS[index].label,message:messages[index],index,active:index<3};
}
export function paymentPresentation(state:string,review:boolean){
 if(review)return {title:"Payment needs review",message:"We could not verify the payment. Do not pay again. Refresh order status or contact the owner.",resume:false};
 if(state==="released")return {title:"Reservation ended",message:"This reservation was released. You may start a new order after checking your payment status.",resume:false};
 if(state==="held")return {title:"Payment pending",message:"Your order is not confirmed until payment is verified.",resume:true};
 return {title:"Checking your order",message:"Refresh order status before attempting another payment.",resume:false};
}
export function pickupWindow(starts:string,ends:string){
 const a=new Date(starts),b=new Date(ends);
 if(!Number.isFinite(a.valueOf())||!Number.isFinite(b.valueOf())||b<=a)return null;
 const day=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"long",month:"short",day:"numeric",year:"numeric"});
 const time=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
 return {day:day.format(a),time:day.format(a)===day.format(b)?time.format(a)+" – "+time.format(b):day.format(a)+" "+time.format(a)+" – "+day.format(b)+" "+time.format(b)};
}

// Presentation-only limit from the last catalog snapshot. Reservation remains server-authoritative.
export function availableBagLimit(drop:{remaining:number;items:readonly {remaining:number}[];slots:readonly {remaining:number}[]}){
 const capacity=(n:number)=>Number.isSafeInteger(n)&&n>0?Math.min(n,4):0;
 return Math.min(4,capacity(drop.remaining),drop.slots.reduce((max,s)=>Math.max(max,capacity(s.remaining)),0),drop.items.reduce((sum,i)=>Math.min(4,sum+capacity(i.remaining)),0));
}

type BagDrop={remaining:number;items:readonly {id:string;price_cents:number;remaining:number}[];slots:readonly {id:string;remaining:number}[]};
// Never silently accept a changed price. Keep only still-valid quantities from the previous quote.
export function reconcileBag(previous:BagDrop,next:BagDrop,quantity:Record<string,number>,slot:string){
 const qty:Record<string,number>={};let left=availableBagLimit(next);
 for(const item of next.items){
  const old=previous.items.find(i=>i.id===item.id),requested=quantity[item.id]??0;
  if(!old||old.price_cents!==item.price_cents||!Number.isSafeInteger(requested)||requested<=0||!Number.isSafeInteger(item.remaining))continue;
  const keep=Math.min(requested,Math.max(0,item.remaining),left);
  if(keep>0){qty[item.id]=keep;left-=keep;}
 }
 const total=Object.values(qty).reduce((a,b)=>a+b,0);
 const pickup=total>0&&next.slots.some(s=>s.id===slot&&s.remaining>=total)?slot:"";
 const changed=Object.entries(quantity).some(([id,n])=>n!==(qty[id]??0))||pickup!==slot;
 return {qty,slot:pickup,changed};
}

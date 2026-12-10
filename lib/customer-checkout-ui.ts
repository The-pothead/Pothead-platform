// Customer checkout presentation contract; no secrets, local storage, or provider credentials.
export type CheckoutSlot={id:string;startsAt:string;endsAt:string;remaining:number};
export type CustomerStockHints={potatoAvailable:boolean;soldOutRecipes:string[];soldOutToppings:string[];soldOutDrinks:string[];soldOutSides:string[];dessertAvailable:boolean;containersAvailable:boolean};
export type CustomerMenuHints={slots:CheckoutSlot[];stock:CustomerStockHints;salesCloseAt:string};
export type OwnedReservation={id:string;dropId:string;slotId:string;state:"held"|"released"|"consumed";subtotalCents:number;revision:number};
export type CustomerPaymentState="reserved"|"unstarted"|"creating"|"attached"|"paid"|"expired_unpaid"|"released";
export type CustomerPaymentStatus={id:string;state:CustomerPaymentState;subtotalCents:number;expiresAt:number|null;url?:string};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const cents=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=100000000;
function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");return v as Record<string,unknown>;}
export function readOwnedReservation(v:unknown):OwnedReservation|null{
 if(v===null)return null;
 const r=record(v);
 if(typeof r.id!=="string"||!uuid.test(r.id)||typeof r.dropId!=="string"||!uuid.test(r.dropId)||typeof r.slotId!=="string"||!uuid.test(r.slotId)||!["held","released","consumed"].includes(String(r.state))||!cents(r.subtotalCents)||!cents(r.revision)||r.revision===0)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 return {id:r.id,dropId:r.dropId,slotId:r.slotId,state:r.state as OwnedReservation["state"],subtotalCents:r.subtotalCents,revision:r.revision};
}
export function readCustomerPayment(v:unknown,id:string):CustomerPaymentStatus{
 const r=record(v);
 if(r.id!==id||!["reserved","unstarted","creating","attached","paid","expired_unpaid","released"].includes(String(r.state))||!cents(r.subtotalCents)||r.expiresAt!==null&&(!Number.isSafeInteger(r.expiresAt)||Number(r.expiresAt)<=0))throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
 let url:string|undefined;
 if(r.url!==undefined){
  if(r.state!=="attached"||typeof r.url!=="string"||r.url.length>4096)throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
  const u=new URL(r.url);if(u.origin!=="https://checkout.stripe.com"||u.username||u.password||!/^\/(?:c|g)\/pay\/cs_test_[A-Za-z0-9]+$/.test(u.pathname))throw Error("PH_CUSTOMER_PAYMENT_UNCERTAIN");
  url=r.url;
 }
 return {id,state:r.state as CustomerPaymentState,subtotalCents:r.subtotalCents,expiresAt:r.expiresAt as number|null,...(url?{url}:{})};
}
export function checkoutMessage(code:string){
 switch(code){
 case "PH_CHECKOUT_SESSION_REQUIRED":return "Your checkout session is unavailable or has expired. Do not pay again if you already submitted payment. Ask our team to help recover your order.";
 case "PH_STOCK_SHORTAGE":return "Something in your bag just sold out. Return to the menu and choose another option.";
 case "PH_INVALID_SLOT":return "That pickup time is no longer available. Choose another time.";
 case "PH_MENU_V2_CONFLICT":case "PH_DROP_CLOSED":return "This menu is no longer accepting new orders.";
 case "PH_CHECKOUT_ALREADY_HELD":return "You already have a checkout in progress. Recover it before starting another.";
 case "PH_PICKUP_DETAILS_REQUIRED":case "PH_INVALID_PICKUP_DETAILS":return "Enter a pickup name, valid US phone number and vehicle details.";
 case "PH_PICKUP_DETAILS_LOCKED":return "Pickup details are locked after payment starts. Contact our team for a correction.";
 case "PH_PAYMENT_REVIEW":case "PH_STRIPE_RECONCILIATION_REQUIRED":case "PH_CUSTOMER_PAYMENT_UNCERTAIN":return "We need to check the existing payment. Do not start another order or pay again.";
 case "PH_CHECKOUT_RATE_LIMIT":return "Ordering is temporarily busy. Try again shortly.";
 default:return "Checkout is temporarily unavailable. Retry the same step; do not submit another payment.";
 }
}
export const pickupTime=(iso:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date(iso));
export async function customerPost(path:"checkout"|"pickup"|"payment"|"tracking"|"receipt",body:unknown,signal?:AbortSignal):Promise<unknown>{
 const r=await fetch("/api/customer/v2/"+path,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify(body),signal:signal??AbortSignal.timeout(55000)});
 const data=await r.json();
 if(!r.ok||data?.ok!==true||data?.previewOnly!==true)throw Error(typeof data?.code==="string"?data.code:"PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 return data.result;
}

export const fulfillmentSteps=["confirmed","preparing","ready","collected"] as const;
export type CustomerRefundState="none"|"approved"|"creating"|"attached"|"succeeded"|"review";
export type CustomerTracking={refundState?:CustomerRefundState;id:string;dropId:string;state:typeof fulfillmentSteps[number];pickupAt:string;pickupEndsAt:string;confirmedAt:string;updatedAt:string;subtotalCents:number;taxCents:number;totalCents:number;lines:{id:string;label:string;cents:number}[];previewOnly:true};
export function readCustomerTracking(v:unknown,id:string,dropId:string):CustomerTracking{
 const r=record(v);
 const fail=():never=>{throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");};
 if(r.id!==id||r.dropId!==dropId||!fulfillmentSteps.includes(r.state as CustomerTracking["state"])||r.previewOnly!==true||!cents(r.subtotalCents)||!cents(r.taxCents)||!cents(r.totalCents)||r.subtotalCents+r.taxCents!==r.totalCents||!Array.isArray(r.lines)||r.lines.length>200)return fail();
 if(r.refundState!==undefined&&!['none','approved','creating','attached','succeeded','review'].includes(String(r.refundState)))return fail();
 const dates=[r.pickupAt,r.pickupEndsAt,r.confirmedAt,r.updatedAt];
 if(dates.some(d=>typeof d!=="string"||!Number.isFinite(Date.parse(d)))||Date.parse(r.pickupEndsAt as string)<=Date.parse(r.pickupAt as string)||Date.parse(r.updatedAt as string)<Date.parse(r.confirmedAt as string))return fail();
 const lines=r.lines.map(v=>{const l=record(v);if(typeof l.id!=="string"||typeof l.label!=="string"||!cents(l.cents))return fail();return {id:l.id,label:l.label,cents:l.cents};});
 if(new Set(lines.map(l=>l.id)).size!==lines.length||lines.reduce((n,l)=>n+l.cents,0)!==r.subtotalCents)return fail();
 return {...(r.refundState!==undefined?{refundState:r.refundState as CustomerRefundState}:{}),id,dropId,state:r.state as CustomerTracking["state"],pickupAt:r.pickupAt as string,pickupEndsAt:r.pickupEndsAt as string,confirmedAt:r.confirmedAt as string,updatedAt:r.updatedAt as string,subtotalCents:r.subtotalCents,taxCents:r.taxCents,totalCents:r.totalCents,lines,previewOnly:true};
}

export function readReceiptAccess(v:unknown){
 const r=record(v),raw=record(r.receipt);
 if(typeof raw.id!=="string"||!uuid.test(raw.id)||typeof raw.dropId!=="string"||!uuid.test(raw.dropId)||!Number.isSafeInteger(r.expiresAt)||Number(r.expiresAt)<=0)throw Error("PH_CUSTOMER_CHECKOUT_UNAVAILABLE");
 return {receipt:readCustomerTracking(raw,raw.id,raw.dropId),expiresAt:r.expiresAt as number};
}

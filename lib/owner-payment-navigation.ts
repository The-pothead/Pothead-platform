// Owner-only navigation and test refund retry data. No credentials or payment facts.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const isOwnerRouteId=(s:unknown):s is string=>typeof s==="string"&&uuid.test(s);
export function ownerPaymentQuery(p:{section?:unknown;drop?:unknown;order?:unknown}){
 if(p.section!=="payments"||!isOwnerRouteId(p.drop))return "";
 const query=new URLSearchParams({section:"payments",drop:p.drop});
 if(isOwnerRouteId(p.order))query.set("order",p.order);
 return "?"+query.toString();
}
export type RefundApproval={action:"approve_refund";id:string;order:string;amount:number;cancel:boolean;reason:string};
export type SavedRefundApproval={drop:string;request:RefundApproval};
export const REFUND_RETRY_STORAGE="pothead-preview-refund-retry-v1";
export function parseSavedRefund(raw:string|null):SavedRefundApproval|null{
 if(!raw||raw.length>2048)return null;
 try{
  const v=JSON.parse(raw),r=v?.request;
  if(!v||Object.keys(v).length!==2||!isOwnerRouteId(v.drop)||!r||Object.keys(r).length!==6||r.action!=="approve_refund"||!isOwnerRouteId(r.id)||!isOwnerRouteId(r.order)||!Number.isSafeInteger(r.amount)||r.amount<1||r.amount>4000000||typeof r.cancel!=="boolean"||typeof r.reason!=="string"||!r.reason.trim()||r.reason.length>200)return null;
  return {drop:v.drop,request:{action:r.action,id:r.id,order:r.order,amount:r.amount,cancel:r.cancel,reason:r.reason}};
 }catch{return null;}
}

import {isOwnerSection} from "./owner-dashboard.ts";
// Preserve only known sections and validated payment identifiers across authentication.
export function ownerWorkspaceQuery(p:{section?:unknown;drop?:unknown;order?:unknown}){
 if(!isOwnerSection(p.section)||p.section==="overview")return "";
 if(p.section==="payments")return ownerPaymentQuery(p)||"?section=payments";
 return "?section="+p.section;
}

export type RefundableOrder={order_id:string;status:string;blocked:boolean;refundable_cents:number};
export function canApproveRefund(order:RefundableOrder|undefined,amount:number,cancel:boolean,reason:string){
 if(!order||order.blocked||order.status==="cancelled"||!Number.isSafeInteger(amount)||amount<1||amount>order.refundable_cents||!reason.trim()||reason.trim().length>200)return false;
 if(cancel)return order.status==="confirmed"&&amount===order.refundable_cents;
 return order.status!=="confirmed"||amount<order.refundable_cents;
}
export function filterPaidOrders<T extends RefundableOrder>(orders:readonly T[],filter:string,search:string){
 const query=search.trim().toLowerCase();
 return orders.filter(p=>(!query||p.order_id.toLowerCase().includes(query))&&(filter==="all"||(filter==="blocked"&&p.blocked)||(filter==="refundable"&&!p.blocked&&p.refundable_cents>0&&p.status!=="cancelled")));
}

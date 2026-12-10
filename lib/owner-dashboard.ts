export const OWNER_SECTIONS=[
 {id:"overview",label:"Overview",description:"Orders, preparation and upcoming pickups",icon:"grid"},
 {id:"orders",label:"Orders",description:"Find orders and manage fulfillment",icon:"orders"},
 {id:"drops",label:"Drops",description:"Plan and publish your sales and pickup schedule",icon:"calendar"},
 {id:"menu",label:"Menu & recipes",description:"Manage prices, recipe versions and ingredient definitions",icon:"menu"},
 {id:"inventory",label:"Inventory",description:"Purchases, stock movements and availability",icon:"inventory"},
 {id:"kitchen",label:"Kitchen & pickup",description:"Preparation requirements and pickup queues",icon:"kitchen"},
 {id:"finances",label:"Finances",description:"Estimate costs, margins and drop contribution",icon:"finance"},
 {id:"payments",label:"Payments",description:"Monitor test reservations, refunds and payment exceptions",icon:"payments"},
 {id:"brand",label:"Brand & promotions",description:"Manage character profiles and storefront campaigns",icon:"brand"},
 {id:"settings",label:"Settings",description:"Access, preferences and diagnostics",icon:"settings"}
] as const;
export type Section=typeof OWNER_SECTIONS[number]["id"];
type OrderSummary={id:string;drop:string;status:string;quantity:number;subtotal_cents:number;pickup:string;items:{name:string;quantity:number}[]};
type DropSummary={id:string;label:string;status:string;capacity:number;remaining:number};
export function overviewMetrics(orders:OrderSummary[],drops:DropSummary[]){
 const booked=orders.filter(o=>o.status!=="cancelled");
 return {bookedCents:booked.reduce((n,o)=>n+o.subtotal_cents,0),bookedPotatoes:booked.reduce((n,o)=>n+o.quantity,0),awaitingPrep:orders.filter(o=>o.status==="confirmed").reduce((n,o)=>n+o.quantity,0),readyOrders:orders.filter(o=>o.status==="ready").length,collectedCents:orders.filter(o=>o.status==="collected").reduce((n,o)=>n+o.subtotal_cents,0),publishedDrops:drops.filter(d=>d.status==="published").length};
}
export function filterOrders<T extends OrderSummary>(orders:T[],status:string,query:string){
 const q=query.trim().toLowerCase();
 return orders.filter(o=>(status==="all"||(status==="active"&&isActiveOrder(o.status))||o.status===status)&&(!q||[o.id,o.drop,...o.items.map(i=>i.name)].some(s=>s.toLowerCase().includes(q)))).sort((a,b)=>a.pickup.localeCompare(b.pickup)||a.id.localeCompare(b.id));
}

export const OWNER_NAV_GROUPS=[{label:"Daily operations",ids:["overview","orders","drops","kitchen"]},{label:"Business",ids:["menu","inventory","finances","payments"]},{label:"Marketing",ids:["brand"]},{label:"Administration",ids:["settings"]}] as const;
export function isOwnerSection(value:unknown):value is Section{return typeof value==="string"&&OWNER_SECTIONS.some(s=>s.id===value);}

export const ACTIVE_ORDER_STATUSES=["confirmed","preparing","ready"] as const;
export function isActiveOrder(status:string){return ACTIVE_ORDER_STATUSES.some(s=>s===status);}
export function orderQueueCounts(orders:readonly OrderSummary[]){
 return {active:orders.filter(o=>isActiveOrder(o.status)).length,confirmed:orders.filter(o=>o.status==="confirmed").length,preparing:orders.filter(o=>o.status==="preparing").length,ready:orders.filter(o=>o.status==="ready").length,collected:orders.filter(o=>o.status==="collected").length,cancelled:orders.filter(o=>o.status==="cancelled").length,all:orders.length};
}
export function activePickupOrders<T extends OrderSummary>(orders:T[]){return filterOrders(orders,"active","");}
export function orderStatusLabel(status:string){return ({confirmed:"To prepare",preparing:"Preparing",ready:"Ready for pickup",collected:"Collected",cancelled:"Cancelled"} as Record<string,string>)[status]??"Unknown status";}

 // Presentation-only actions; the server remains authoritative.
export function kitchenOrderActions(status:string,mode?:string):string[]{
 if(status==="confirmed")return mode==="demo"?["preparing","cancelled"]:["preparing"];
 if(status==="preparing")return ["ready"];
 if(status==="ready")return ["collected"];
 return [];
}

 // Keep the current page when possible; return to the last valid page when a queue shrinks.
export function validQueueOffset(offset:number,total:number,pageSize:number){
 if(!Number.isSafeInteger(pageSize)||pageSize<1||!Number.isSafeInteger(total)||total<1)return 0;
 const requested=Number.isSafeInteger(offset)&&offset>=0?Math.floor(offset/pageSize)*pageSize:0;
 return Math.min(requested,Math.floor((total-1)/pageSize)*pageSize);
}

export type OrderSort="pickup_asc"|"pickup_desc"|"value_desc"|"quantity_desc";
export function sortOrderQueue<T extends OrderSummary>(orders:readonly T[],sort:OrderSort):T[]{
 const pickup=(a:T,b:T)=>(Date.parse(a.pickup)-Date.parse(b.pickup)||a.pickup.localeCompare(b.pickup)||a.id.localeCompare(b.id));
 return [...orders].sort((a,b)=>sort==="pickup_desc"?pickup(b,a):sort==="value_desc"?b.subtotal_cents-a.subtotal_cents||pickup(a,b):sort==="quantity_desc"?b.quantity-a.quantity||pickup(a,b):pickup(a,b));
}
// Group only active orders with valid pickup times. This is scheduled workload,
// not a sales forecast, capacity forecast or transaction time series.
export function pickupWorkload(orders:readonly OrderSummary[]){
 const groups=new Map<number,{pickup:string;orders:number;potatoes:number}>();
 for(const o of orders){if(!isActiveOrder(o.status))continue;const at=Date.parse(o.pickup);if(!Number.isFinite(at))continue;const g=groups.get(at)??{pickup:new Date(at).toISOString(),orders:0,potatoes:0};g.orders++;g.potatoes+=o.quantity;groups.set(at,g);}
 return [...groups.entries()].sort(([a],[b])=>a-b).map(([,v])=>v);
}

import {cookies,headers as requestHeaders} from "next/headers";
import {COOKIE,sameOrigin} from "../../../../lib/owner-auth";
import {ownerRpc,ownerWorkspaceConfig} from "../../../../lib/preview-api";
import {customerCheckoutConfig} from "../../../../lib/customer-checkout-transport";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export async function GET(){
 const cfg=ownerWorkspaceConfig();if(!cfg)return respond({ok:false},503);
 if((await requestHeaders()).get("host")!==new URL(cfg.origin).host)return respond({ok:false},403);
 const token=(await cookies()).get(COOKIE)?.value;
 const catalog=await ownerRpc(cfg,token,"catalog");if(!catalog.ok)return respond({ok:false},catalog.status);
 const queue=await ownerRpc(cfg,token,"queue");if(!queue.ok)return respond({ok:false},queue.status);
 return respond({ok:true,drops:catalog.data,orders:queue.data});
}
export async function POST(req:Request){
 const cfg=ownerWorkspaceConfig();if(!cfg)return respond({ok:false},503);
 if(!sameOrigin(cfg,req))return respond({ok:false},403);
 if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json"||!req.body)return respond({ok:false},415);
 const reader=req.body.getReader();let raw="",size=0;const decoder=new TextDecoder("utf-8",{fatal:true});
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>24576){await reader.cancel();return respond({ok:false},413);}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();
  const b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b))return respond({ok:false},400);
  const token=(await cookies()).get(COOKIE)?.value;
  if(b.action==="issue_guest_pass"&&Object.keys(b).length===1){
   const r=await ownerRpc(cfg,token,"issue_guest_pass");return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
  }
  if(b.action==="create_drop"&&Object.keys(b).length===11&&uuid(b.key)&&uuid(b.template)&&typeof b.label==="string"&&[b.capacity,b.interval,b.slotCapacity].every(Number.isInteger)&&[b.open,b.close,b.start,b.end].every(v=>typeof v==="string")){
   const r=await ownerRpc(cfg,token,"create_drop",{p_key:b.key,p_template:b.template,p_label:b.label,p_capacity:b.capacity,p_interval:b.interval,p_slot_capacity:b.slotCapacity,p_open:b.open,p_close:b.close,p_start:b.start,p_end:b.end});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
  }
  if(b.action==="drop_status"&&Object.keys(b).length===3&&uuid(b.drop)&&["published","closed"].includes(b.target)){
   const r=await ownerRpc(cfg,token,"drop_status",{p_drop:b.drop,p_target:b.target});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
  }
  if(["menu_v2_customer_kitchen","menu_v2_customer_finance","menu_v2_customer_receipt"].includes(b.action)){
   const customer=customerCheckoutConfig();
   if(!customer||customer.origin!==cfg.origin)return respond({ok:false},503);
   const validOffset=Number.isSafeInteger(b.offset)&&b.offset>=0&&b.offset<=10000&&b.offset%20===0;
   if(b.action==="menu_v2_customer_kitchen"&&Object.keys(b).length===4&&uuid(b.drop)&&(b.slot===null||uuid(b.slot))&&validOffset){const r=await ownerRpc(cfg,token,b.action,{p_drop:b.drop,p_slot:b.slot,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
   if(b.action==="menu_v2_customer_finance"&&Object.keys(b).length===3&&uuid(b.drop)&&validOffset){const r=await ownerRpc(cfg,token,b.action,{p_drop:b.drop,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
   if(b.action==="menu_v2_customer_receipt"&&Object.keys(b).length===3&&uuid(b.drop)&&uuid(b.id)){const r=await ownerRpc(cfg,token,b.action,{p_drop:b.drop,p_id:b.id});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
   return respond({ok:false},400);
  }
  if(b.action==="menu_v2_customer_fulfill"&&Object.keys(b).length===7&&uuid(b.drop)&&uuid(b.id)&&uuid(b.request)&&["confirmed","preparing","ready"].includes(b.expected)&&["preparing","ready","collected"].includes(b.next)&&typeof b.verified==="boolean"){
   const customer=customerCheckoutConfig();if(!customer||customer.origin!==cfg.origin)return respond({ok:false},503);
   const r=await ownerRpc(cfg,token,"menu_v2_customer_fulfill",{p_drop:b.drop,p_id:b.id,p_request:b.request,p_expected:b.expected,p_next:b.next,p_verified:b.verified});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
  }
  if(b.action==="menu_v2_fulfill"&&Object.keys(b).length===8&&uuid(b.drop)&&uuid(b.id)&&uuid(b.request)&&["confirmed","preparing","ready"].includes(b.expected)&&["preparing","ready","collected"].includes(b.next)&&["white_pickup","blue_sedan","black_suv"].includes(b.vehicle)&&typeof b.verified==="boolean"){const r=await ownerRpc(cfg,token,"menu_v2_fulfill",{p_drop:b.drop,p_id:b.id,p_request:b.request,p_expected:b.expected,p_next:b.next,p_vehicle:b.vehicle,p_verified:b.verified});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu_v2_receipt"&&Object.keys(b).length===3&&uuid(b.drop)&&uuid(b.id)){const r=await ownerRpc(cfg,token,"menu_v2_receipt",{p_drop:b.drop,p_id:b.id});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu_v2_finance"&&Object.keys(b).length===3&&uuid(b.drop)&&Number.isSafeInteger(b.offset)&&b.offset>=0&&b.offset<=10000&&b.offset%20===0){const r=await ownerRpc(cfg,token,"menu_v2_finance",{p_drop:b.drop,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu_v2_kitchen"&&Object.keys(b).length===4&&uuid(b.drop)&&(b.slot===null||uuid(b.slot))&&Number.isSafeInteger(b.offset)&&b.offset>=0&&b.offset<=10000&&b.offset%20===0){const r=await ownerRpc(cfg,token,"menu_v2_kitchen",{p_drop:b.drop,p_slot:b.slot,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu_v2_stock"&&Object.keys(b).length===3&&uuid(b.drop)&&Number.isSafeInteger(b.revision)&&b.revision>0){const r=await ownerRpc(cfg,token,"menu_v2_stock",{p_drop:b.drop,p_revision:b.revision});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="save_menu_v2_stock"&&Object.keys(b).length===4&&uuid(b.drop)&&Number.isSafeInteger(b.revision)&&b.revision>0&&b.budget&&typeof b.budget==="object"&&!Array.isArray(b.budget)&&Object.values(b.budget).every(v=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=100000000)){const r=await ownerRpc(cfg,token,"save_menu_v2_stock",{p_drop:b.drop,p_revision:b.revision,p_budget:b.budget});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu_v2_drop"&&Object.keys(b).length===2&&uuid(b.drop)){const r=await ownerRpc(cfg,token,"menu_v2_drop",{p_drop:b.drop});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="save_menu_v2_drop"&&Object.keys(b).length===6&&uuid(b.id)&&uuid(b.drop)&&Number.isSafeInteger(b.expected)&&b.expected>=0&&b.versions&&typeof b.versions==="object"&&!Array.isArray(b.versions)&&b.selection&&typeof b.selection==="object"&&!Array.isArray(b.selection)){const r=await ownerRpc(cfg,token,"save_menu_v2_drop",{p_id:b.id,p_drop:b.drop,p_expected:b.expected,p_versions:b.versions,p_selection:b.selection});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu_v2"&&Object.keys(b).length===1){const r=await ownerRpc(cfg,token,"menu_v2");return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="save_menu_v2"&&Object.keys(b).length===6&&uuid(b.id)&&["recipe","topping","side","drink","policy","drop"].includes(b.kind)&&typeof b.key==="string"&&Number.isSafeInteger(b.expected)&&b.expected>=0&&b.payload&&typeof b.payload==="object"&&!Array.isArray(b.payload)){const r=await ownerRpc(cfg,token,"save_menu_v2",{p_id:b.id,p_kind:b.kind,p_key:b.key,p_expected:b.expected,p_payload:b.payload});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="menu"&&Object.keys(b).length===1){const r=await ownerRpc(cfg,token,"menu");return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="inventory_definition"&&Object.keys(b).length===6&&uuid(b.id)&&[b.sku,b.name,b.kind,b.unit].every(v=>typeof v==="string")){const r=await ownerRpc(cfg,token,"inventory_definition",{p_id:b.id,p_sku:b.sku,p_name:b.name,p_kind:b.kind,p_unit:b.unit});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="save_recipe"&&Object.keys(b).length===7&&uuid(b.id)&&typeof b.menu==="string"&&Number.isInteger(b.price)&&typeof b.description==="string"&&typeof b.allergens==="string"&&Array.isArray(b.components)){const r=await ownerRpc(cfg,token,"save_recipe",{p_id:b.id,p_menu:b.menu,p_price:b.price,p_description:b.description,p_allergens:b.allergens,p_components:b.components});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="publish_recipe"&&Object.keys(b).length===2&&uuid(b.id)){const r=await ownerRpc(cfg,token,"publish_recipe",{p_id:b.id});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="refresh_draft_menu"&&Object.keys(b).length===2&&uuid(b.drop)){const r=await ownerRpc(cfg,token,"refresh_draft_menu",{p_drop:b.drop});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if((b.action==="stock"||b.action==="enable_stock")&&Object.keys(b).length===1){const r=await ownerRpc(cfg,token,b.action);return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="stock_move"&&Object.keys(b).length===8&&uuid(b.id)&&uuid(b.item)&&typeof b.kind==="string"&&typeof b.quantity==="number"&&Number.isFinite(b.quantity)&&typeof b.unit==="string"&&(b.cost===null||Number.isSafeInteger(b.cost))&&typeof b.note==="string"){const r=await ownerRpc(cfg,token,"stock_move",{p_id:b.id,p_item:b.item,p_kind:b.kind,p_quantity:b.quantity,p_unit:b.unit,p_cost:b.cost,p_note:b.note});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="pickup_search"&&Object.keys(b).length===4&&uuid(b.drop)&&(b.slot===null||uuid(b.slot))&&typeof b.query==="string"&&b.query.trim().length>=1&&b.query.length<=160){const r=await ownerRpc(cfg,token,"pickup_search",{p_drop:b.drop,p_slot:b.slot,p_query:b.query.trim()});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="kitchen"&&Object.keys(b).length===5&&uuid(b.drop)&&(b.slot===null||uuid(b.slot))&&["all","confirmed","preparing","ready","collected","cancelled"].includes(b.status)&&Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=1000000){const r=await ownerRpc(cfg,token,"kitchen",{p_drop:b.drop,p_slot:b.slot,p_status:b.status,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="finance"&&Object.keys(b).length===3&&uuid(b.drop)&&Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=1000000){const r=await ownerRpc(cfg,token,"finance",{p_drop:b.drop,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="expense"&&Object.keys(b).length===7&&uuid(b.id)&&uuid(b.drop)&&typeof b.category==="string"&&typeof b.description==="string"&&Number.isSafeInteger(b.amount)&&typeof b.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(b.date)){const r=await ownerRpc(cfg,token,"expense",{p_id:b.id,p_drop:b.drop,p_category:b.category,p_description:b.description,p_amount:b.amount,p_date:b.date});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="void_expense"&&Object.keys(b).length===3&&uuid(b.id)&&typeof b.reason==="string"){const r=await ownerRpc(cfg,token,"void_expense",{p_id:b.id,p_reason:b.reason});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="waitlist"&&Object.keys(b).length===2&&uuid(b.drop)){const r=await ownerRpc(cfg,token,"waitlist",{p_drop:b.drop});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="notifications"&&Object.keys(b).length===3&&uuid(b.drop)&&Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=1000000){const r=await ownerRpc(cfg,token,"notifications",{p_drop:b.drop,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="payments"&&Object.keys(b).length===3&&uuid(b.drop)&&Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=1000000){const r=await ownerRpc(cfg,token,"payments",{p_drop:b.drop,p_offset:b.offset});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="approve_refund"&&Object.keys(b).length===6&&uuid(b.id)&&uuid(b.order)&&Number.isSafeInteger(b.amount)&&b.amount>=1&&b.amount<=4000000&&typeof b.cancel==="boolean"&&typeof b.reason==="string"&&b.reason.trim().length>=1&&b.reason.trim().length<=200){const r=await ownerRpc(cfg,token,"approve_refund",{p_id:b.id,p_order:b.order,p_amount:b.amount,p_cancel:b.cancel,p_reason:b.reason});return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);}
  if(b.action==="place"&&Object.keys(b).length===5&&uuid(b.drop)&&uuid(b.slot)&&uuid(b.key)&&Array.isArray(b.lines)){
   const r=await ownerRpc(cfg,token,"place",{p_drop:b.drop,p_slot:b.slot,p_key:b.key,p_lines:b.lines});
   return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
  }
  if(b.action==="transition"&&Object.keys(b).length===3&&uuid(b.order)&&["preparing","ready","collected","cancelled"].includes(b.target)){
   const r=await ownerRpc(cfg,token,"transition",{p_order:b.order,p_target:b.target});
   return respond(r.ok?{ok:true,result:r.data}:{ok:false,...r.data},r.status);
  }
  return respond({ok:false},400);
 }catch{return respond({ok:false},400);}finally{reader.releaseLock();}
}

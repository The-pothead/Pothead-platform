// Trusted server adapter input construction only. No route or database permission is exposed.
import {parseMenuV2QuoteRequest,authoritativePreviewQuote} from "./menu-v2-quote-request.ts";
import {kitchenPreview} from "./menu-v2-kitchen.ts";
import {stockDemand} from "./menu-v2-stock.ts";
import type {SnapshotMenu} from "./menu-v2-snapshot";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function reservationRehearsal(id:string,slot:string,raw:unknown,menu:SnapshotMenu){
 if(!uuid.test(id)||!uuid.test(slot))throw Error("PH_INVALID_V2_REHEARSAL");
 const request=parseMenuV2QuoteRequest(raw);
 const quote=authoritativePreviewQuote(request,menu);
 const kitchen=kitchenPreview(request.potatoes,request.extras,menu.availability,menu.catalog);
 const demand=stockDemand(kitchen,slot);
 const revision=Number(request.version.slice(37));
 if(!Number.isSafeInteger(revision)||revision<1||revision>2147483647||!Number.isSafeInteger(quote.subtotalCents)||quote.subtotalCents<0||quote.subtotalCents>100000000)throw Error("PH_INVALID_V2_REHEARSAL");
 return {p_id:id,p_drop:request.dropId,p_revision:revision,p_slot:slot,p_request:request,p_quote:quote,p_kitchen:kitchen,p_demand:demand};
}

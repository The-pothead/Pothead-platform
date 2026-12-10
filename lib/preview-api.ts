// Server-only helpers; never import into a client component.
import {authConfig,permanentOwnerSandbox,isOwner,validToken,type AuthConfig} from "./owner-auth";
export const PREVIEW_REF="yozgttytfcfornpsxcie";
export function previewConnection(env:Record<string,string|undefined>=process.env){
 if(env.VERCEL_ENV==="production"||env.POTHEAD_AUTH_PROJECT_REF!==PREVIEW_REF||env.POTHEAD_AUTH_URL!==`https://${PREVIEW_REF}.supabase.co`||!env.POTHEAD_AUTH_PUBLISHABLE_KEY?.startsWith("sb_publishable_"))return null;
 return {url:env.POTHEAD_AUTH_URL,key:env.POTHEAD_AUTH_PUBLISHABLE_KEY};
}
export function previewAuth():AuthConfig|null{
 if(!previewConnection())return null;
 return authConfig();
}
// Owner workspace may use the isolated sandbox on the permanent host; guest/payment gates do not inherit this exception.
export function ownerWorkspaceConfig(env:Record<string,string|undefined>=process.env):AuthConfig|null{
 if(permanentOwnerSandbox(env))return authConfig(env);
 return previewConnection(env)?authConfig(env):null;
}
export async function ownerRpc(config:AuthConfig,token:unknown,name:"catalog"|"queue"|"place"|"transition"|"issue_guest_pass"|"create_drop"|"drop_status"|"menu"|"inventory_definition"|"save_recipe"|"publish_recipe"|"refresh_draft_menu"|"stock"|"stock_move"|"enable_stock"|"kitchen"|"finance"|"expense"|"void_expense"|"payments"|"approve_refund"|"checkout_reserve"|"notifications"|"waitlist"|"pickup_search"|"menu_v2"|"save_menu_v2"|"menu_v2_drop"|"save_menu_v2_drop"|"menu_v2_stock"|"save_menu_v2_stock"|"menu_v2_kitchen"|"menu_v2_receipt"|"menu_v2_finance"|"menu_v2_fulfill"|"menu_v2_customer_publication"|"menu_v2_customer_kitchen"|"menu_v2_customer_finance"|"menu_v2_customer_receipt"|"menu_v2_customer_fulfill"|"menu_v2_customer_refund"|"menu_v2_customer_tax"|"menu_v2_customer_exceptions"|"menu_v2_customer_recovery_health"|"menu_v2_customer_retry_read"|"brand_content"|"save_brand_content",body:unknown={}){
 if(!validToken(token)||!await isOwner(config,token))return {ok:false as const,status:403,data:null};
 try{
 const res=await fetch(config.url+"/rest/v1/rpc/pothead_preview_"+name,{method:"POST",headers:{apikey:config.key,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 const data=await res.json();
 if(!res.ok){if((name==="payments"||name==="approve_refund")&&data?.code==="PGRST202")return {ok:false as const,status:503,data:{code:"PH_COMMERCE_NOT_INSTALLED"}};const allowed=["PH_CAPACITY_DROP","PH_CAPACITY_ITEM","PH_CAPACITY_SLOT","PH_DROP_CLOSED","PH_INVALID_SLOT","PH_STALE_PRICE","PH_ITEM_UNAVAILABLE","PH_INVALID_CART","PH_INVALID_TRANSITION","PH_IDEMPOTENCY_CONFLICT","PH_PREVIEW_DISABLED","PH_OWNER_REQUIRED","PH_ORDER_NOT_FOUND","PH_PASS_LIMIT","PH_INVALID_DROP","PH_INVALID_SCHEDULE","PH_SLOT_CAPACITY","PH_INVALID_TEMPLATE","PH_INVALID_DROP_TRANSITION","PH_INVALID_RECIPE","PH_INVALID_INVENTORY","PH_DUPLICATE_SKU","PH_INVENTORY_LIMIT","PH_DRAFT_ONLY","PH_STOCK_SHORTAGE","PH_INVALID_STOCK_EVENT","PH_OPENING_EXISTS","PH_LEGACY_ALLOCATIONS","PH_STOCK_EMPTY","PH_INVALID_KITCHEN_FILTER","PH_INVALID_FINANCE_FILTER","PH_INVALID_EXPENSE","PH_INVALID_PAYMENT_FILTER","PH_INVALID_NOTIFICATION_FILTER","PH_REFUND_APPROVAL_DISABLED","PH_INVALID_REFUND","PH_REFUND_REVIEW","PH_REFUND_REQUIRED","PH_CANCELLATION_PENDING","PH_CHECKOUT_DISABLED","PH_RESERVATION_WINDOW","PH_STOCK_REQUIRED","PH_INVALID_PAYMENT_QUOTE","PH_PAYMENT_REVIEW","PH_INVALID_MENU_V2","PH_MENU_V2_CONFLICT","PH_MENU_V2_REQUIRED","PH_INVALID_STOCK_PLAN","PH_STOCK_PLAN_IMMUTABLE","PH_STOCK_HOLDS_ACTIVE","PH_INVALID_CUSTOMER_PUBLICATION","PH_V2_CUSTOMER_DISABLED","PH_V2_DROP_ALREADY_USED","PH_STOCK_PLAN_REQUIRED","PH_V2_CUSTOMER_DROP","PH_INVALID_V2_KITCHEN","PH_INVALID_V2_FINANCE","PH_INVALID_V2_RECEIPT","PH_V2_RECEIPT_UNAVAILABLE","PH_V2_PAID_REQUIRED","PH_INVALID_V2_FULFILLMENT","PH_V2_FULFILLMENT_CONFLICT","PH_PICKUP_DETAILS_REQUIRED","PH_INVALID_CUSTOMER_REFUND","PH_CUSTOMER_REFUND_DISABLED","PH_CUSTOMER_REFUND_REVIEW_REQUIRED","PH_CUSTOMER_REFUND_PENDING","PH_INVALID_TAX_POLICY","PH_TAX_POLICY_LOCKED","PH_V2_TAX_POLICY_REQUIRED","PH_INVALID_RECOVERY_REQUEST","PH_RECOVERY_MANUAL_REVIEW","PH_V2_CUSTOMER_RECOVERY_DISABLED","PH_INVALID_BRAND_CONTENT","PH_BRAND_CONTENT_CONFLICT","PH_BRAND_CONTENT_LIMIT"];const code=allowed.includes(data?.message)?data.message:"PH_REQUEST_FAILED";return {ok:false as const,status:code==="PH_OWNER_REQUIRED"?403:409,data:{code}};}
 return {ok:true as const,status:200,data};
 }catch{return {ok:false as const,status:503,data:{code:"PH_REQUEST_FAILED"}};}
}

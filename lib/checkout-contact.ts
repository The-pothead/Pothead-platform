// Checkout data is order-bound, never persisted in browser storage or Stripe metadata.
export type CheckoutContact={firstName:string;lastName:string;email:string;phone:string;vehicleMake:string;vehicleModel:string;vehicleColor:string;emailMarketingOptIn:boolean;smsOrderOptIn:boolean};
export const emptyContact:CheckoutContact={firstName:"",lastName:"",email:"",phone:"",vehicleMake:"",vehicleModel:"",vehicleColor:"",emailMarketingOptIn:false,smsOrderOptIn:false};
export const SMS_ORDER_CONSENT_VERSION=1;
export const SMS_ORDER_CONSENT_TEXT="Optional: I agree to receive text messages from The Pothead about this order, including confirmation, pickup reminders, readiness, cancellation and refunds. Not required to purchase. Message and data rates may apply. No promotional texts. Preview only — no texts will be sent.";
const fields=["firstName","lastName","email","phone","vehicleMake","vehicleModel","vehicleColor","emailMarketingOptIn"] as const;
function line(v:unknown,max:number,optional=false){
 if(typeof v!=="string"||[...v].some(c=>{const n=c.charCodeAt(0);return n<32||(n>=127&&n<=159)||n===8232||n===8233;})||v.length>max)throw Error("PH_INVALID_CONTACT");
 const s=v.trim();if(!s&&!optional)throw Error("PH_INVALID_CONTACT");return s;
}
export function parseCheckoutContact(value:unknown):CheckoutContact{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("PH_INVALID_CONTACT");
 const v=value as Record<string,unknown>;
 if((Object.keys(v).length!==fields.length&&Object.keys(v).length!==fields.length+1)||!fields.every(k=>Object.hasOwn(v,k))||Object.keys(v).some(k=>!fields.some(f=>f===k)&&k!=="smsOrderOptIn")||typeof v.emailMarketingOptIn!=="boolean"||(Object.hasOwn(v,"smsOrderOptIn")&&typeof v.smsOrderOptIn!=="boolean"))throw Error("PH_INVALID_CONTACT");
 const email=line(v.email,254);
 if(!/^[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(email)||email.includes("..")||email.startsWith(".")||email.split("@")[0].endsWith(".")||email.split("@")[0].length>64)throw Error("PH_INVALID_CONTACT");
 let phone=line(v.phone,32).replace(/[ ().-]/g,"");
 if(/^\d{10}$/.test(phone))phone="+1"+phone;
 else if(/^1\d{10}$/.test(phone))phone="+"+phone;
 if(!/^\+[1-9]\d{7,14}$/.test(phone))throw Error("PH_INVALID_CONTACT");
 return {firstName:line(v.firstName,80),lastName:line(v.lastName,80,true),email,phone,vehicleMake:line(v.vehicleMake,60),vehicleModel:line(v.vehicleModel,60),vehicleColor:line(v.vehicleColor,40),emailMarketingOptIn:v.emailMarketingOptIn,smsOrderOptIn:v.smsOrderOptIn===true};
}

export type PickupVehicle=Pick<CheckoutContact,"vehicleMake"|"vehicleModel"|"vehicleColor">;
export function parsePickupVehicle(value:unknown):PickupVehicle{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("PH_INVALID_VEHICLE");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).length!==3||!["vehicleMake","vehicleModel","vehicleColor"].every(k=>Object.hasOwn(v,k)))throw Error("PH_INVALID_VEHICLE");
 try{return {vehicleMake:line(v.vehicleMake,60),vehicleModel:line(v.vehicleModel,60),vehicleColor:line(v.vehicleColor,40)};}catch{throw Error("PH_INVALID_VEHICLE");}
}

// Server-only opaque browser checkout capability. Never include it in client responses or URLs.
import {createHash} from "node:crypto";
export const GUEST_COOKIE="__Host-pothead-checkout";
export const GUEST_COOKIE_SECONDS=8*24*60*60;
export function validGuestCode(v:unknown):v is string{return typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);}
export function readGuestCookie(req:Request):string|null{
 const values=(req.headers.get("cookie")??"").split(";").map(p=>p.trim()).filter(p=>p.startsWith(GUEST_COOKIE+"=")).map(p=>p.slice(GUEST_COOKIE.length+1));
 return values.length===1&&validGuestCode(values[0])?values[0]:null;
}
export function sessionTag(code:string):string{return createHash("sha256").update("pothead-browser-v1:"+code).digest("hex");}
export function guestRequestCode(req:Request,body:Record<string,unknown>):string|null{
 const cookie=readGuestCookie(req);
 if(Object.hasOwn(body,"code"))return validGuestCode(body.code)&&(!cookie||cookie===body.code)?body.code:null;
 return cookie&&req.headers.get("x-pothead-session")===sessionTag(cookie)?cookie:null;
}
export function guestCookie(code:string):string{
 if(!validGuestCode(code))throw Error("PH_INVALID_PASS");
 return GUEST_COOKIE+"="+code+"; Path=/; Max-Age="+GUEST_COOKIE_SECONDS+"; HttpOnly; Secure; SameSite=Lax";
}

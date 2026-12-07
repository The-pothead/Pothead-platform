// Server-only credential construction for future verified delivery. No outbound email here.
import {randomBytes,createHash} from "node:crypto";
import {PREVIEW_ORIGIN} from "./payment-contract.ts";
export type RecoveryPurpose="challenge"|"receipt";
export function recoveryDigest(token:string,purpose:RecoveryPurpose){
 if(!/^[a-f0-9]{64}$/.test(token)||!["challenge","receipt"].includes(purpose))throw Error("PH_RECOVERY_UNAVAILABLE");
 return createHash("sha256").update("pothead-recovery-v1:"+purpose+":"+token).digest("hex");
}
export function newRecoveryCredential(purpose:RecoveryPurpose){
 const token=randomBytes(32).toString("hex");
 return {token,digest:recoveryDigest(token,purpose)};
}
// Fragment keeps the bearer secret out of HTTP request paths and standard referrer headers.
// The future redemption page must read it only on explicit user confirmation, clear the fragment,
// and POST the token to a same-origin endpoint. Never redeem on an email link scanner's GET.
export function receiptRecoveryLink(token:string){
 recoveryDigest(token,"challenge");
 const target=new URL("/guest/recover",PREVIEW_ORIGIN);
 target.hash="token="+token;
 return target.href;
}

// Server-only by import convention: never import this module from a client component.
export type AuthConfig={url:string;key:string;origin:string};
type Environment=Record<string,string|undefined>;
const PRODUCTION_REF="zwosrfdbjmdyieyorryt";
export const PERMANENT_ORIGIN="https://the-pothead.vercel.app";
const SANDBOX_REF="yozgttytfcfornpsxcie";
export function permanentOwnerSandbox(env:Environment=process.env){return env.VERCEL_ENV==="production"&&env.POTHEAD_PERMANENT_OWNER_SANDBOX==="true"&&env.POTHEAD_AUTH_PROJECT_REF===SANDBOX_REF&&env.POTHEAD_AUTH_URL===`https://${SANDBOX_REF}.supabase.co`&&env.POTHEAD_AUTH_ORIGIN===PERMANENT_ORIGIN;}
export const COOKIE="__Host-pothead-owner";
export const SESSION_SECONDS=900;
export function authConfig(env:Environment=process.env):AuthConfig|null{
  if(env.POTHEAD_AUTH_ENABLED!=="true"||(env.VERCEL_ENV==="production"&&!permanentOwnerSandbox(env)))return null;
  const ref=env.POTHEAD_AUTH_PROJECT_REF;
  const key=env.POTHEAD_AUTH_PUBLISHABLE_KEY;
  const url=env.POTHEAD_AUTH_URL;
  const origin=env.POTHEAD_AUTH_ORIGIN;
  if(!ref||! /^[a-z0-9]{20}$/.test(ref)||ref===PRODUCTION_REF||url!==`https://${ref}.supabase.co`||!key?.startsWith("sb_publishable_")||!origin)return null;
  try{const u=new URL(origin);if(u.protocol!=="https:"||u.origin!==origin||u.username||u.password)return null;}catch{return null;}
  return {url,key,origin};
}
export function validToken(value:unknown):value is string{
  return typeof value==="string"&&value.length<=3500&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
}
type Fetcher=typeof fetch;
async function upstream(config:AuthConfig,path:string,method:string,token?:string,body?:unknown,send:Fetcher=fetch){
  const headers:Record<string,string>={apikey:config.key,Accept:"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  if(body!==undefined)headers["Content-Type"]="application/json";
  return send(config.url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
}
export async function isOwner(config:AuthConfig,token:unknown,send:Fetcher=fetch):Promise<boolean>{
  if(!validToken(token))return false;
  try{
    const user=await upstream(config,"/auth/v1/user","GET",token,undefined,send);
    if(!user.ok){console.warn("PH_AUTH_USER_CHECK_FAILED",{status:user.status});return false;}
    const identity=await user.json();
    if(!identity||typeof identity.id!=="string"||identity.is_anonymous!==false)return false;
    const rpc=await upstream(config,"/rest/v1/rpc/pothead_owner_session","POST",token,{},send);
    if(!rpc.ok){console.warn("PH_AUTH_MEMBERSHIP_RPC_FAILED",{status:rpc.status});return false;}
    const authorized=(await rpc.json())===true;
    if(!authorized)console.warn("PH_AUTH_MEMBERSHIP_DENIED");
    return authorized;
  }catch{return false;}
}
export async function revoke(config:AuthConfig,token:unknown,send:Fetcher=fetch):Promise<boolean>{
  if(!validToken(token))return false;
  try{const res=await upstream(config,"/auth/v1/logout?scope=local","POST",token,undefined,send);return res.ok;}catch{return false;}
}
export async function login(config:AuthConfig,email:string,password:string,send:Fetcher=fetch):Promise<{token:string;maxAge:number}|null>{
  if(!email||email.length>254||!email.includes("@")||!password||password.length>1024)return null;
  let token:unknown;
  try{
    const response=await upstream(config,"/auth/v1/token?grant_type=password","POST",undefined,{email,password},send);
    if(!response.ok){console.warn("PH_AUTH_PASSWORD_GRANT_FAILED",{status:response.status});return null;}
    const body=await response.json();
    token=body.access_token;
    if(!validToken(token)||typeof body.expires_in!=="number"||!Number.isFinite(body.expires_in)||body.expires_in<=0||!await isOwner(config,token,send)){
      await revoke(config,token,send);return null;
    }
    const maxAge=Math.min(SESSION_SECONDS,Math.floor(body.expires_in)-5);
    if(maxAge<=0){await revoke(config,token,send);return null;}
    return {token,maxAge};
  }catch{await revoke(config,token,send);return null;}
}
export function sameOrigin(config:AuthConfig,request:Request):boolean{
  return new URL(request.url).origin===config.origin&&request.headers.get("origin")===config.origin;
}
// Browser forms and privacy-aware clients can omit Origin. Only accept a
// same-origin Referer when Origin is absent AND browser Fetch Metadata confirms
// same-origin. Explicit null or mismatched Origin is always rejected.
export function sameOriginForm(config:AuthConfig,request:Request):boolean{
  if(new URL(request.url).origin!==config.origin)return false;
  const origin=request.headers.get("origin");
  if(origin!==null)return origin===config.origin;
  if(request.headers.get("sec-fetch-site")!=="same-origin")return false;
  const referer=request.headers.get("referer");
  try{return !!referer&&new URL(referer).origin===config.origin;}catch{return false;}
}
export async function readCredentials(request:Request):Promise<{email:string;password:string}|null>{
  if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/x-www-form-urlencoded"||!request.body)return null;
  const reader=request.body.getReader();let bytes=0,raw="";const decoder=new TextDecoder("utf-8",{fatal:true});
  try{
    while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}
    raw+=decoder.decode();const form=new URLSearchParams(raw);
    if([...form.keys()].length!==2||form.getAll("email").length!==1||form.getAll("password").length!==1)return null;
    const email=form.get("email")?.trim()??"",password=form.get("password")??"";
    return email.length<=254&&password.length<=1024?{email,password}:null;
  }catch{return null;}finally{reader.releaseLock();}
}
